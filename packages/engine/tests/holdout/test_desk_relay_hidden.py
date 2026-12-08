"""Hidden (the relay, ADR 0147 items 8, 12, 13): only the school's own page requests since the desk began, never a
message a parent would see, a parent with no phone waits, nothing printed carries a name, a phone or words; it runs as
the engine's own role (app_engine) through the logged door `pii.requests_to_relay`; and a note about one child never
lands in a chat labelled with another class. Fake Chatwoot, no network; all rows made up and rolled back."""

import os

import psycopg
import pytest
from typer.testing import CliRunner

from engine.core import db
from engine.desk import relay
from tests import parent_desk_rows as desk
from tests.test_desk_relay import FakeChat, chats_of, sibling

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
    for secret in ("AChild", "BChild", "Parent", "9000000", "Secret", "secret"):
        assert secret not in got.output


def test_the_command_says_chatwoot_stopped_it_and_fails(school, monkeypatch):
    from engine import cli_school
    from engine.adapters.chatwoot import ChatwootError
    from engine.cli import app

    class Down(FakeChat):
        def find_conversation(self, phone):
            raise ChatwootError("chatwoot refused the chat search (HTTP 401)")

    desk.file(school, school["a"]["parent"], "grievance", body="Secret words about AChild")
    monkeypatch.setattr(cli_school, "relay_chat", lambda: Down({}))
    monkeypatch.setattr(db, "connect", lambda url=None: _Held(school["c"]))
    monkeypatch.setattr(school["c"], "commit", lambda: None)
    got = CliRunner().invoke(app, ["desk", "relay"])
    assert got.exit_code == 1
    assert got.output.strip() == "relay stopped: chatwoot refused the chat search (HTTP 401)"


def test_the_command_counts_what_could_not_be_posted_and_fails(school, monkeypatch):
    from engine import cli_school
    from engine.cli import app
    from tests.test_desk_relay import Flaky

    desk.file(school, school["a"]["parent"], "grievance", body="Secret words about AChild")
    desk.file(school, school["b"]["parent"], "concern", body="More secret words")
    chat = Flaky({"9000000101": 1, "9000000201": 2}, broken={1})
    monkeypatch.setattr(cli_school, "relay_chat", lambda: chat)
    monkeypatch.setattr(db, "connect", lambda url=None: _Held(school["c"]))
    monkeypatch.setattr(school["c"], "commit", lambda: None)
    got = CliRunner().invoke(app, ["desk", "relay"])
    assert got.exit_code == 1
    assert got.output.strip().splitlines() == [
        "relay: 1 posted, 1 waiting for a chat",
        "relay: 1 could not be posted",
    ]
    for secret in ("AChild", "BChild", "Parent", "9000000", "Secret", "secret"):
        assert secret not in got.output


def test_it_runs_as_the_engines_own_role_which_cannot_read_a_childs_name_directly(school):
    c, a = school["c"], school["a"]
    desk.file(school, a["parent"], "concern", a["child"])
    desk.file(school, school["b"]["parent"], "concern")
    c.execute("set local role app_engine")
    chat = FakeChat({"9000000101": 5, "9000000201": 6})
    assert relay.relay(c, school["tenant"], chat) == (2, 0)
    assert len(chats_of(school)) == 2
    with pytest.raises(psycopg.errors.InsufficientPrivilege), c.transaction():
        c.execute("select first_name from pii.child limit 1")


def test_each_child_named_is_logged_by_the_door(school):
    a = school["a"]
    desk.file(school, a["parent"], "concern", a["child"])
    relay.relay(school["c"], school["tenant"], FakeChat({"9000000101": 5}))
    got = school["c"].execute(
        "select count(*) as n from access_log where tenant_id = %s and child_id = %s and action = 'relay_request'",
        (school["tenant"], a["child"]),
    )
    assert got.fetchone()["n"] >= 1


def test_a_sibling_note_takes_off_every_class_label_but_keeps_the_others_before_posting(school):
    a = school["a"]
    kid, _ = sibling(school)
    desk.file(school, a["parent"], "concern", kid)
    chat = FakeChat({"9000000101": 5}, {5: ["urgent", "class-k2-f", "fees"]})
    assert relay.relay(school["c"], school["tenant"], chat) == (1, 0)
    assert chat.calls == [("labels", 5), ("set_labels", 5, ["urgent", "fees"]), ("send", 5)]
    assert chat.tags[5] == ["urgent", "fees"] and chat.sent[0][2] is True


def test_a_note_about_no_child_in_a_class_labelled_chat_takes_the_class_label_off_first(school):
    desk.file(school, school["a"]["parent"], "grievance", body="The bus was late.")
    chat = FakeChat({"9000000101": 5}, {5: ["class-k2-f", "urgent"]})
    assert relay.relay(school["c"], school["tenant"], chat) == (1, 0)
    assert chat.calls == [("labels", 5), ("set_labels", 5, ["urgent"]), ("send", 5)]


def test_a_child_in_no_class_counts_as_no_class(school):
    b = school["b"]  # B's child is in no class
    desk.file(school, b["parent"], "concern", b["child"])
    chat = FakeChat({"9000000201": 6}, {6: ["class-k2-f"]})
    assert relay.relay(school["c"], school["tenant"], chat) == (1, 0)
    assert chat.calls == [("labels", 6), ("set_labels", 6, []), ("send", 6)]


def test_a_chat_labelled_exactly_with_the_childs_class_is_untouched(school):
    a = school["a"]
    kid, label = sibling(school)
    desk.file(school, a["parent"], "concern", kid)
    chat = FakeChat({"9000000101": 5}, {5: ["urgent", label]})
    assert relay.relay(school["c"], school["tenant"], chat) == (1, 0)
    assert chat.tags[5] == ["urgent", label]
    assert not any(call[0] == "set_labels" for call in chat.calls)


def test_a_chat_with_two_classes_falls_to_the_office_even_when_one_is_the_childs(school):
    a = school["a"]
    desk.file(school, a["parent"], "concern", a["child"])
    chat = FakeChat({"9000000101": 5}, {5: ["class-k2-f", "class-k2-z"]})
    relay.relay(school["c"], school["tenant"], chat)
    assert chat.tags[5] == []


def test_an_unlabelled_chat_is_untouched_and_given_no_label(school):
    a = school["a"]
    desk.file(school, a["parent"], "concern", a["child"])
    desk.file(school, school["b"]["parent"], "grievance")
    chat = FakeChat({"9000000101": 5, "9000000201": 6}, {6: ["urgent"]})
    assert relay.relay(school["c"], school["tenant"], chat) == (2, 0)
    assert chat.tags.get(5, []) == [] and chat.tags[6] == ["urgent"]
    assert not any(call[0] == "set_labels" for call in chat.calls)


def test_a_labelled_request_is_posted_once_over_two_runs(school):
    kid, _ = sibling(school)
    desk.file(school, school["a"]["parent"], "concern", kid)
    chat = FakeChat({"9000000101": 5}, {5: ["class-k2-f"]})
    assert relay.relay(school["c"], school["tenant"], chat) == (1, 0)
    assert relay.relay(school["c"], school["tenant"], chat) == (0, 0)
    assert len(chat.sent) == 1 and len(chats_of(school)) == 1
