"""Hidden (the relay, ADR 0147 items 8, 12): only the school's own page requests since the desk began, never a
message a parent would see, a parent with no phone waits, and nothing printed carries a name, a phone or words. Fake
Chatwoot, no network; all rows made up and rolled back."""

import os

import pytest
from typer.testing import CliRunner

from engine.core import db
from engine.desk import relay
from tests import parent_desk_rows as desk
from tests.test_desk_relay import FakeChat, chats_of

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = desk.a_desk_school(c)
        monkeypatch.setenv("TENANT_SLUG", s["slug"])
        yield s
        c.rollback()


def _outside(s, parent):
    return (
        s["c"]
        .execute(
            "select pii.file_parent_request(%s, null, 'concern', 'From the desk', null, null, 'outside') as id",
            (parent,),
        )
        .fetchone()["id"]
    )


def test_every_post_is_a_private_note(school):
    a, b = school["a"], school["b"]
    desk.file(school, a["parent"], "concern")
    desk.file(school, a["parents"][1], "grievance")
    desk.file(school, b["parent"], "concern")
    chat = FakeChat({"9000000101": 1, "9000000102": 2, "9000000201": 3})
    assert relay.relay(school["c"], school["tenant"], chat) == (3, 0)
    assert len(chat.sent) == 3 and all(private is True for _, _, private in chat.sent)


def test_requests_from_the_desk_itself_and_from_before_the_desk_are_not_posted(school):
    _outside(school, school["b"]["parent"])
    old = desk.file(school, school["b"]["parent"], "concern")
    school["c"].execute(
        "update pii.parent_request set created_at = %s::timestamptz - interval '1 day' where id = %s",
        (relay.CHAT_SINCE, old),
    )
    chat = FakeChat({"9000000201": 3})
    assert relay.relay(school["c"], school["tenant"], chat) == (0, 0)
    assert chat.sent == [] and chats_of(school) == []


def test_another_schools_request_is_not_posted(school):
    other = desk.a_desk_school(school["c"])
    desk.file(other, other["b"]["parent"], "concern")
    chat = FakeChat({"9000000201": 3})
    assert relay.relay(school["c"], school["tenant"], chat) == (0, 0)
    assert chat.sent == [] and chat.asked == []


def test_a_parent_with_no_phone_waits_and_chatwoot_is_not_asked(school):
    school["c"].execute("update pii.parent set phone = null where parent_id = %s", (school["b"]["parent"],))
    desk.file(school, school["b"]["parent"], "concern")
    chat = FakeChat({})
    assert relay.relay(school["c"], school["tenant"], chat) == (0, 1)
    assert chat.asked == []


def test_each_posted_request_is_handed_to_done_once(school):
    desk.file(school, school["b"]["parent"], "concern")
    desk.file(school, school["b"]["parent"], "grievance")
    calls = []
    relay.relay(
        school["c"],
        school["tenant"],
        FakeChat({"9000000201": 3}),
        lambda: calls.append(len(chats_of(school))),
    )
    assert calls == [1, 2]


class _Held:
    """The test's own connection as `db.connect` hands it out: never closed, committed or rolled back by the command."""

    def __init__(self, conn):
        self.conn = conn

    def __enter__(self):
        return self.conn

    def __exit__(self, *exc):
        return False


def test_the_command_prints_counts_only(school, monkeypatch):
    from engine import cli_school
    from engine.cli import app

    desk.file(school, school["a"]["parent"], "grievance", body="Secret words about AChild")
    desk.file(school, school["b"]["parent"], "concern", body="More secret words")
    chat = FakeChat({"9000000101": 1})
    monkeypatch.setattr(cli_school, "relay_chat", lambda: chat)
    monkeypatch.setattr(db, "connect", lambda url=None: _Held(school["c"]))
    monkeypatch.setattr(school["c"], "commit", lambda: None)
    got = CliRunner().invoke(app, ["desk", "relay"])
    assert got.exit_code == 0, got.output
    assert got.output.strip() == "relay: 1 posted, 1 waiting for a chat"
