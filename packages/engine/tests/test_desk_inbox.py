"""The educators' parent tickets (engine/desk/inbox.py and the /desk/chats routes, #1108, ADR 0150 items 3-5), against a
fake Chatwoot in memory: no network, no database. Every name, number and word is made up."""

import pytest
from fastapi.testclient import TestClient

from engine.adapters.chatwoot import ChatwootError
from engine.api.app import app
from engine.api.routes import desk
from engine.desk import inbox

K2F, K2G = "class-k2-f", "class-k2-g"
T0 = 1_700_000_000


def msg(mid, kind, text, at, *, private=False, name="Ritu Shah"):
    """kind 0 parent, 1 school, 2 activity, 3 template (Chatwoot's message_type)."""
    return {
        "id": mid,
        "content": text,
        "message_type": kind,
        "private": private,
        "created_at": at,
        "sender": {"name": name},
    }


def conv(cid, labels, status, last, *, name="Ritu Shah", phone="+919000000101", can_reply=True):
    return {
        "id": cid,
        "labels": labels,
        "status": status,
        "inbox_id": 3,
        "can_reply": can_reply,
        "timestamp": last["created_at"] if last else T0,
        "last_non_activity_message": last,
        "meta": {"sender": {"name": name, "phone_number": phone}},
    }


class FakeChat:
    """The adapter's methods over a dict of chats; every call kept in `calls`."""

    def __init__(self, convs, msgs=None):
        self.convs = {c["id"]: c for c in convs}
        self.msgs = msgs or {}
        self.calls: list = []

    def chats(self, label, status):
        self.calls.append(("chats", label, status))
        return [
            c
            for c in self.convs.values()
            if (label is None or label in c["labels"]) and (status == "all" or c["status"] == status)
        ]

    def chat(self, conversation):
        self.calls.append(("chat", conversation))
        return self.convs[conversation]

    def messages(self, conversation):
        self.calls.append(("messages", conversation))
        return self.msgs.get(conversation, [])

    def labels(self, conversation):
        self.calls.append(("labels", conversation))
        return list(self.convs[conversation]["labels"])

    def set_labels(self, conversation, labels):
        self.calls.append(("set_labels", conversation, labels))
        self.convs[conversation]["labels"] = list(labels)

    def send(self, conversation, text, *, private):
        self.calls.append(("send", conversation, text, private))

    def set_status(self, conversation, status):
        self.calls.append(("set_status", conversation, status))
        self.convs[conversation]["status"] = status


def k2f_desk():
    return FakeChat(
        [
            # waiting 3 hours, a grievance
            conv(
                41, [K2F, "grievance"], "open", msg(1, 0, "The bus was late again today " * 5, T0 - 3 * 3600)
            ),
            # waiting 1 hour, no name but the number
            conv(42, ["absence", K2F], "open", msg(2, 0, "Sick today", T0 - 3600), name="+91 90000 00102"),
            # answered by the school 2 hours ago, still open
            conv(43, [K2F], "open", msg(3, 1, "Thank you, noted", T0 - 7200)),
            # resolved yesterday
            conv(44, [K2F, "concern"], "resolved", msg(4, 0, "Thanks!", T0 - 86400)),
            # another class
            conv(51, [K2G], "open", msg(5, 0, "K2 G words", T0 - 9000)),
        ],
        {
            41: [
                msg(10, 0, "The bus was late", T0 - 4 * 3600),
                msg(11, 2, "Conversation was marked open", T0 - 4 * 3600 + 1),
                msg(12, 1, "Asha (K2 F educator)\nSorry, checking", T0 - 3.5 * 3600, name="Asha"),
                msg(13, 1, "Office: bus 4 again", T0 - 3.2 * 3600, private=True, name="Asha"),
                msg(14, 0, "Again today", T0 - 3 * 3600),
            ]
        },
    )


def test_the_queue_shows_my_class_waiting_longest_first_then_answered_newest_first():
    rows = inbox.queue(k2f_desk(), labels=[K2F], every=False, show="all")
    assert [(r["id"], r["state"]) for r in rows] == [
        (41, "waiting"),
        (42, "waiting"),
        (43, "answered"),
        (44, "answered"),
    ]
    first = rows[0]
    assert first["labels"] == [K2F]
    assert first["topic"] == "grievance"
    assert first["who"] == "Ritu Shah"
    assert first["last_from"] == "parent"
    assert first["since"] == T0 - 3 * 3600
    assert len(first["last"]) == inbox.LAST_CHARS
    assert rows[1]["who"] == "A parent" and rows[1]["topic"] == "absence"
    assert rows[2]["last_from"] == "school" and rows[2]["topic"] is None


def test_waiting_and_answered_filter_the_queue():
    d = k2f_desk()
    assert [r["id"] for r in inbox.queue(d, labels=[K2F], every=False, show="waiting")] == [41, 42]
    assert [r["id"] for r in inbox.queue(k2f_desk(), labels=[K2F], every=False, show="answered")] == [43, 44]
    with pytest.raises(ValueError):
        inbox.queue(d, labels=[K2F], every=False, show="mine")


def test_the_coordinator_sees_every_class_and_the_chats_with_none():
    d = k2f_desk()
    d.convs[60] = conv(60, [], "open", msg(6, 0, "Who do I ask?", T0 - 600))
    rows = inbox.queue(d, labels=[], every=True, show="waiting")
    assert [r["id"] for r in rows] == [41, 51, 42, 60]
    assert rows[-1]["labels"] == []
    assert ("chats", None, "open") in d.calls


def test_a_ticket_reads_oldest_first_without_activity_and_with_notes_marked():
    d = k2f_desk()
    t = inbox.ticket(d, 41, labels=[K2F], every=False)
    assert t["id"] == 41 and t["can_reply"] is True and t["state"] == "waiting"
    assert [(m["kind"], m["who"]) for m in t["messages"]] == [
        ("parent", "Ritu Shah"),
        ("school", "Asha"),
        ("note", "Asha"),
        ("parent", "Ritu Shah"),
    ]
    assert t["messages"][0] == {
        "at": T0 - 4 * 3600,
        "kind": "parent",
        "who": "Ritu Shah",
        "text": "The bus was late",
    }


def test_an_answer_is_signed_and_sent_when_sending_is_on():
    d = k2f_desk()
    got = inbox.answer(
        d,
        41,
        "  The bus is fixed.  ",
        labels=[K2F],
        every=False,
        as_note=False,
        signer="Asha (K2 F educator)",
        env={"DESK_SEND": "on"},
    )
    assert got == {"as": "message", "why": None}
    assert ("send", 41, "Asha (K2 F educator)\nThe bus is fixed.", False) in d.calls


def test_an_answer_becomes_a_note_and_says_why():
    on = {"DESK_SEND": "on"}
    d = k2f_desk()
    kw = {"labels": [K2F], "every": False, "signer": "Asha"}
    assert inbox.answer(d, 41, "x", as_note=True, env=on, **kw) == {"as": "note", "why": "asked"}
    assert inbox.answer(d, 41, "x", as_note=False, env={}, **kw) == {"as": "note", "why": "sending_off"}
    d.convs[41]["can_reply"] = False
    assert inbox.answer(d, 41, "x", as_note=False, env=on, **kw) == {"as": "note", "why": "window_closed"}
    assert [c[3] for c in d.calls if c[0] == "send"] == [True, True, True]


def test_an_empty_answer_is_refused_before_anything_is_called():
    d = k2f_desk()
    with pytest.raises(ValueError, match="Write the answer first"):
        inbox.answer(d, 41, "  \n ", labels=[K2F], every=False, as_note=False, signer="Asha", env={})
    assert d.calls == []


def test_close_resolves_my_chat():
    d = k2f_desk()
    inbox.close(d, 43, labels=[K2F], every=False)
    assert d.calls[-1] == ("set_status", 43, "resolved")


def test_put_in_class_keeps_the_topic_and_replaces_the_class():
    d = k2f_desk()
    d.convs[60] = conv(60, ["transport", K2G], "open", msg(6, 0, "Bus?", T0))
    assert inbox.put_in_class(d, 60, K2F, every=True) == ["transport", K2F]
    assert d.convs[60]["labels"] == ["transport", K2F]


def test_another_classs_chat_is_refused():
    d = k2f_desk()
    with pytest.raises(inbox.NotYours):
        inbox.ticket(d, 51, labels=[K2F], every=False)
    assert not any(c[0] in ("chat", "messages") for c in d.calls)


# --- the routes, with Chatwoot faked through the get_chat dependency ---------------------------------------------------


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", "k")
    monkeypatch.delenv("DESK_SEND", raising=False)
    fake = k2f_desk()
    app.dependency_overrides[desk.get_chat] = lambda: fake
    try:
        with TestClient(app, headers={"X-Engine-Key": "k"}) as c:
            c.fake = fake
            yield c
    finally:
        app.dependency_overrides.clear()


def test_the_routes_list_open_answer_and_refuse_another_class(client):
    got = client.get("/desk/chats", params={"labels": f"{K2F},", "show": "waiting"})
    assert got.status_code == 200
    assert [r["id"] for r in got.json()] == [41, 42]
    assert "9000000101" not in got.text and "phone" not in got.text

    one = client.get("/desk/chats/41", params={"labels": K2F})
    assert one.status_code == 200 and len(one.json()["messages"]) == 4

    sent = client.post("/desk/chats/41/answer", json={"labels": [K2F], "text": "Noted", "signer": "Asha"})
    assert sent.status_code == 200 and sent.json() == {"as": "note", "why": "sending_off"}

    blank = client.post("/desk/chats/41/answer", json={"labels": [K2F], "text": " ", "signer": "Asha"})
    assert blank.status_code == 422 and "Write the answer first" in blank.text

    other = client.get("/desk/chats/51", params={"labels": K2F})
    assert other.status_code == 404
    assert other.json()["detail"] == "This ticket is not from a class you teach today: nothing is shown."


def test_the_routes_say_when_chatwoot_does_not_answer(client):
    def down(*a, **k):
        raise ChatwootError("chatwoot did not answer (ConnectError)")

    client.fake.labels = down
    got = client.post("/desk/chats/41/close", json={"labels": [K2F]})
    assert got.status_code == 502
    assert got.json()["detail"] == "The school's WhatsApp desk is not answering. Nothing was sent."
