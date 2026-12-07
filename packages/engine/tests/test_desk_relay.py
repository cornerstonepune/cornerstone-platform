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
    """Chatwoot as the relay sees it: `chats` maps a ten-digit phone to its chat; every call kept."""

    def __init__(self, chats: dict[str, int]):
        self.chats = chats
        self.asked: list[str] = []
        self.sent: list[tuple[int, str, bool]] = []

    def find_conversation(self, phone):
        self.asked.append(phone)
        return self.chats.get(phone)

    def send(self, conversation, text, *, private):
        self.sent.append((conversation, text, private))


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = desk.a_desk_school(c)
        monkeypatch.setenv("TENANT_SLUG", s["slug"])
        yield s
        c.rollback()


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
