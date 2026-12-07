"""The relay (engine/desk/relay.py and `engine desk relay`, ADR 0147 items 4, 6, 12): each request sent from a
parent's page goes into the parent's Chatwoot chat as a private note, and the chat is recorded. Fake Chatwoot, no
network; all rows made up and rolled back."""

import datetime as dt
import os

import pytest

from engine.core import db
from engine.desk import relay
from tests import parent_desk_rows as desk

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


class FakeChat:
    """Chatwoot as the relay sees it: `chats` maps a ten-digit phone to its chat, `tags` a chat to its labels; every
    call kept, in order, in `calls`."""

    def __init__(self, chats: dict[str, int], tags: dict[int, list[str]] | None = None):
        self.chats = chats
        self.tags = tags or {}
        self.asked: list[str] = []
        self.sent: list[tuple[int, str, bool]] = []
        self.calls: list[tuple] = []

    def find_conversation(self, phone):
        self.asked.append(phone)
        return self.chats.get(phone)

    def send(self, conversation, text, *, private):
        self.calls.append(("send", conversation))
        self.sent.append((conversation, text, private))

    def labels(self, conversation):
        self.calls.append(("labels", conversation))
        return list(self.tags.get(conversation, []))

    def set_labels(self, conversation, labels):
        self.calls.append(("set_labels", conversation, list(labels)))
        self.tags[conversation] = list(labels)


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = desk.a_desk_school(c)
        monkeypatch.setenv("TENANT_SLUG", s["slug"])
        yield s
        c.rollback()


def sibling(s, family: str = "a"):
    """A second made-up child in family `family`, in a class of its own → (child id, its Chatwoot class label)."""
    c, t = s["c"], s["tenant"]
    kid = c.execute("insert into child (tenant_id, band, active) values (%s, 'K2', true) returning id", (t,))
    kid = kid.fetchone()["id"]
    c.execute(
        "insert into pii.child (tenant_id, child_id, first_name, last_name) values (%s, %s, 'Sib', 'Testfamily')",
        (t, kid),
    )
    c.execute(
        "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)",
        (kid, t, s[family]["family"]),
    )
    cls = desk.enrol(s, kid)
    row = c.execute("select grade_code, section from school_class where id = %s", (cls,)).fetchone()
    return kid, "class-" + row["grade_code"].lower() + "-" + row["section"].lower()


def chats_of(s):
    return (
        s["c"]
        .execute(
            "select request_id, tenant_id, conversation from parent_request_chat where tenant_id = %s",
            (s["tenant"],),
        )
        .fetchall()
    )


def test_a_request_from_the_page_goes_into_the_parents_chat_as_a_private_note(school):
    req = desk.file(school, school["b"]["parent"], "grievance", body="The bus was late.")
    chat = FakeChat({"9000000201": 88})
    assert relay.relay(school["c"], school["tenant"], chat) == (1, 0)
    assert chat.asked == ["9000000201"]
    assert chat.sent == [(88, "From the parent's page: Grievance.\nThe bus was late.", True)]
    assert chats_of(school) == [{"request_id": req, "tenant_id": school["tenant"], "conversation": 88}]


def test_an_absence_note_names_the_child_and_the_days(school):
    a = school["a"]
    desk.file(
        school, a["parent"], "absence", a["child"], "Fever.", (dt.date(2027, 1, 4), dt.date(2027, 1, 5))
    )
    chat = FakeChat({"9000000101": 5})
    relay.relay(school["c"], school["tenant"], chat)
    assert chat.sent == [
        (5, "From the parent's page: Absence, AChild, absent 2027-01-04 to 2027-01-05.\nFever.", True)
    ]


def test_a_request_already_in_a_chat_is_not_posted_again(school):
    desk.file(school, school["b"]["parent"], "concern")
    chat = FakeChat({"9000000201": 88})
    relay.relay(school["c"], school["tenant"], chat)
    assert relay.relay(school["c"], school["tenant"], chat) == (0, 0)
    assert len(chat.sent) == 1


def test_a_parent_with_no_chat_yet_waits_and_nothing_is_recorded(school):
    desk.file(school, school["b"]["parent"], "concern")
    chat = FakeChat({})
    assert relay.relay(school["c"], school["tenant"], chat) == (0, 1)
    assert chat.sent == [] and chats_of(school) == []


def test_a_chat_labelled_with_the_childs_own_class_is_posted_into_as_it_stands(school):
    a = school["a"]
    desk.file(school, a["parent"], "concern", a["child"], "Made-up words")
    chat = FakeChat({"9000000101": 5}, {5: ["class-k2-f"]})
    assert relay.relay(school["c"], school["tenant"], chat) == (1, 0)
    assert chat.tags == {5: ["class-k2-f"]}
    assert chat.sent == [(5, "From the parent's page: Concern, AChild.\nMade-up words", True)]


def test_a_note_about_a_sibling_in_another_class_takes_the_class_label_off_first(school):
    a = school["a"]
    kid, _ = sibling(school)
    desk.file(school, a["parent"], "concern", kid, "Made-up words")
    chat = FakeChat({"9000000101": 5}, {5: ["class-k2-f"]})
    assert relay.relay(school["c"], school["tenant"], chat) == (1, 0)
    assert chat.tags == {5: []}
    assert chat.calls == [("labels", 5), ("set_labels", 5, []), ("send", 5)]


class Flaky(FakeChat):
    """Chatwoot that refuses to post into the chats in `broken`."""

    def __init__(self, chats, broken, tags=None):
        super().__init__(chats, tags)
        self.broken = set(broken)

    def send(self, conversation, text, *, private):
        if conversation in self.broken:
            raise RuntimeError("Chatwoot said no")
        super().send(conversation, text, private=private)


def test_one_request_that_fails_to_post_does_not_stop_the_newer_ones(school):
    old = desk.file(school, school["a"]["parent"], "concern", body="Older")
    new = desk.file(school, school["b"]["parent"], "concern", body="Newer")
    chat = Flaky({"9000000101": 5, "9000000201": 6}, broken={5})
    assert relay.relay(school["c"], school["tenant"], chat) == (1, 1)
    assert [r["request_id"] for r in chats_of(school)] == [new]
    assert old not in [r["request_id"] for r in chats_of(school)]


def test_a_parent_with_no_chat_yet_is_waited_for_without_naming_the_child(school):
    a = school["a"]
    desk.file(school, a["parent"], "concern", a["child"])
    for _ in range(3):
        assert relay.relay(school["c"], school["tenant"], FakeChat({})) == (0, 1)
    got = school["c"].execute(
        "select count(*) as n from access_log where tenant_id = %s and action = 'relay_request'",
        (school["tenant"],),
    )
    assert got.fetchone()["n"] == 0


class DownFor(FakeChat):
    """Chatwoot that stops answering when asked for any phone in `down` (ADR 0164 item 10)."""

    def __init__(self, chats, down, tags=None):
        super().__init__(chats, tags)
        self.down = set(down)

    def find_conversation(self, phone):
        if phone in self.down:
            raise RuntimeError("Chatwoot is not answering")
        return super().find_conversation(phone)


def test_chatwoot_not_answering_stops_the_run_and_keeps_what_was_posted(school):
    first = desk.file(school, school["a"]["parent"], "concern", body="Older")
    newer = desk.file(school, school["b"]["parent"], "concern", body="Newer")
    school["c"].execute(  # one transaction gives both the same now(): make the order certain
        "update pii.parent_request set created_at = created_at + interval '1 second' where id = %s", (newer,)
    )
    called = []
    chat = DownFor({"9000000101": 5}, down={"9000000201"})
    with pytest.raises(RuntimeError):
        relay.relay(school["c"], school["tenant"], chat, lambda: called.append(1))
    assert [r["request_id"] for r in chats_of(school)] == [first]
    assert called == [1]


def test_a_request_that_fails_to_post_is_counted_as_failed(school):
    desk.file(school, school["a"]["parent"], "concern", body="Older")
    desk.file(school, school["b"]["parent"], "concern", body="Newer")
    failures = []
    chat = Flaky({"9000000101": 5, "9000000201": 6}, broken={5})
    assert relay.relay(school["c"], school["tenant"], chat, failed=lambda: failures.append(1)) == (1, 1)
    assert failures == [1]


class Refused(Exception):
    def __init__(self, status):
        super().__init__(f"chatwoot refused the chat (HTTP {status})")
        self.status = status


class RefusesOne(FakeChat):
    """Chatwoot that refuses one contact (`phone`) with HTTP `status` and answers for the rest."""

    def __init__(self, chats, phone, status):
        super().__init__(chats)
        self.phone, self.status = phone, status

    def find_conversation(self, phone):
        if phone == self.phone:
            raise Refused(self.status)
        return super().find_conversation(phone)


def test_one_contact_chatwoot_refuses_does_not_block_the_newer_requests(school):
    older = desk.file(school, school["a"]["parent"], "concern", body="Older")
    newer = desk.file(school, school["b"]["parent"], "concern", body="Newer")
    school["c"].execute(
        "update pii.parent_request set created_at = created_at + interval '1 second' where id = %s", (newer,)
    )
    failures = []
    chat = RefusesOne({"9000000201": 6}, "9000000101", 422)
    assert relay.relay(school["c"], school["tenant"], chat, failed=lambda: failures.append(1)) == (1, 1)
    assert [r["request_id"] for r in chats_of(school)] == [newer] and older and failures == [1]


@pytest.mark.parametrize("status", [None, 401, 403, 500, 503])
def test_chatwoot_down_or_refusing_the_token_stops_the_run(school, status):
    desk.file(school, school["a"]["parent"], "concern", body="One")
    with pytest.raises(Refused):
        relay.relay(school["c"], school["tenant"], RefusesOne({}, "9000000101", status))
