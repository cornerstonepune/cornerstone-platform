"""A message with no words says what it was (#1209): Nimish saw "You:" with nothing after it on live, 8 Dec 2026. Against
the fake Chatwoot of test_desk_inbox.py; no network, no database. Every name and word is made up."""

import pytest

from engine.desk import inbox
from tests.test_desk_inbox import K2F, T0, FakeChat, conv, msg


def with_files(m, *types):
    return {**m, "attachments": [{"file_type": t} for t in types]}


@pytest.mark.parametrize(
    ("kind", "said"),
    [
        ("image", "(a photo)"),
        ("audio", "(a voice note)"),
        ("video", "(a video)"),
        ("file", "(a file)"),
        ("location", "(a location)"),
        ("contact", "(a contact)"),
        ("sticker", "(no words)"),
    ],
)
def test_an_attachment_with_no_words_is_named(kind, said):
    assert inbox.words(with_files(msg(1, 0, None, T0), kind)) == said
    assert inbox.words(with_files(msg(1, 0, "  ", T0), kind)) == said


def test_words_win_over_an_attachment_and_are_stripped():
    assert inbox.words(with_files(msg(1, 0, "  Here is the form \n", T0), "image")) == "Here is the form"


def test_the_first_attachment_names_it_and_none_at_all_says_no_words():
    assert inbox.words(with_files(msg(1, 0, "", T0), "audio", "image")) == "(a voice note)"
    assert inbox.words(msg(1, 1, "", T0)) == "(no words)"
    assert inbox.words(msg(1, 1, None, T0)) == "(no words)"
    assert inbox.words(None) == "(no words)"


def test_the_queue_and_the_ticket_name_a_photo_instead_of_nothing():
    photo = with_files(msg(21, 0, None, T0 - 600, name="Pia Pear"), "image")
    blank = msg(22, 1, "", T0 - 60, name="Office")
    chat = FakeChat([conv(7, [K2F], "open", blank, name="Pia Pear")], {7: [photo, blank]})
    (row,) = inbox.queue(chat, labels=[K2F], every=False, show="all")
    assert row["last"] == "(no words)"
    t = inbox.ticket(chat, 7, labels=[K2F], every=False)
    assert [m["text"] for m in t["messages"]] == ["(a photo)", "(no words)"]


def test_a_chat_with_no_message_at_all_has_no_last_words():
    chat = FakeChat([conv(8, [K2F], "open", None, name="Pia Pear")], {8: []})
    (row,) = inbox.queue(chat, labels=[K2F], every=False, show="all")
    assert row["last"] == ""
