"""A note for staff moves nothing (#1223). Nimish, live 8 Dec 2026: an answered chat jumped to "waiting on us" with a
wait of 0 min after he saved a note. Against the fake Chatwoot of test_desk_inbox.py; no network, no database. Every
name and word is made up."""

from engine.desk import inbox
from tests.test_desk_inbox import K2F, T0, FakeChat, conv, msg

ASK = msg(31, 0, "Is Friday a holiday?", T0 - 7200, name="Pia Pear")
ANSWER = msg(32, 1, "Yes, Friday is a holiday.", T0 - 3600, name="Office")
NOTE = msg(33, 1, "Asha: told the class too", T0 - 60, private=True, name="Asha")


def test_a_note_after_an_answer_leaves_the_ticket_answered():
    chat = FakeChat([conv(9, [K2F], "open", NOTE, name="Pia Pear")], {9: [ASK, ANSWER, NOTE]})
    (row,) = inbox.queue(chat, labels=[K2F], every=False, show="all")
    assert (row["state"], row["last_from"], row["since"], row["last"]) == (
        "answered",
        "school",
        T0 - 3600,
        "Yes, Friday is a holiday.",
    )
    assert inbox.ticket(chat, 9, labels=[K2F], every=False)["state"] == "answered"


def test_a_note_on_a_waiting_chat_keeps_the_parents_wait():
    chat = FakeChat([conv(10, [K2F], "open", NOTE, name="Pia Pear")], {10: [ASK, NOTE]})
    (row,) = inbox.queue(chat, labels=[K2F], every=False, show="waiting")
    assert (row["state"], row["since"], row["last_from"]) == ("waiting", T0 - 7200, "parent")
    t = inbox.ticket(chat, 10, labels=[K2F], every=False)
    assert t["state"] == "waiting"
    assert [m["kind"] for m in t["messages"]] == ["parent", "note"]


def test_messages_are_read_only_for_a_chat_whose_newest_is_a_note():
    chat = FakeChat(
        [conv(11, [K2F], "open", ANSWER, name="Pia Pear"), conv(12, [K2F], "open", NOTE, name="Pia Pear")],
        {11: [ASK, ANSWER], 12: [ASK, ANSWER, NOTE]},
    )
    inbox.queue(chat, labels=[K2F], every=False, show="all")
    assert [c for c in chat.calls if c[0] == "messages"] == [("messages", 12)]
