"""Hidden tests for the educators' parent tickets (#1108, ADR 0150 item 4; ADR 0147 item 15): a chat of another class is
refused before it is read or written, a label that is not a class reaches nothing, no phone number leaves the engine,
put-in-class is the coordinator's and head's only, and sending is off unless the switch says "on". No network, no
database: the fake Chatwoot of tests/test_desk_inbox.py."""

import json

import pytest
from fastapi.testclient import TestClient

from engine.adapters import chatwoot
from engine.api.app import app
from engine.api.routes import desk
from engine.desk import inbox
from tests.test_desk_inbox import K2F, K2G, T0, FakeChat, conv, k2f_desk, msg

PHONE_DIGITS = "9000000101"

WRITES = ("send", "set_status", "set_labels")


def writes(d):
    return [c for c in d.calls if c[0] in WRITES]


@pytest.mark.parametrize("labels", [[K2F], [], ["grievance", "class-"]])
def test_another_classs_chat_is_refused_for_reading_answering_and_closing(labels):
    d = k2f_desk()
    with pytest.raises(inbox.NotYours):
        inbox.ticket(d, 51, labels=labels, every=False)
    with pytest.raises(inbox.NotYours):
        inbox.answer(
            d, 51, "hi", labels=labels, every=False, as_note=False, signer="Asha", env={"DESK_SEND": "on"}
        )
    with pytest.raises(inbox.NotYours):
        inbox.answer(d, 51, "hi", labels=labels, every=False, as_note=True, signer="Asha", env={})
    with pytest.raises(inbox.NotYours):
        inbox.close(d, 51, labels=labels, every=False)
    assert writes(d) == []
    assert not any(c[0] in ("chat", "messages") for c in d.calls)


def test_a_chat_with_no_class_is_refused_to_an_educator_and_shown_to_every():
    d = k2f_desk()
    d.convs[60] = conv(60, ["grievance"], "open", msg(6, 0, "Private matter", T0))
    with pytest.raises(inbox.NotYours):
        inbox.ticket(d, 60, labels=[K2F], every=False)
    assert inbox.ticket(d, 60, labels=[], every=True)["id"] == 60


def test_labels_that_are_not_classes_list_nothing():
    d = k2f_desk()
    for labels in (["grievance"], ["absence", "concern"], ["class-"], []):
        assert inbox.queue(d, labels=labels, every=False, show="all") == []
    assert not any(
        c[0] == "chats" and c[1] in (None, "grievance", "absence", "concern", "class-") for c in d.calls
    )


def test_the_queue_keeps_only_chats_carrying_my_class_whatever_chatwoot_returns():
    """Whether Chatwoot's labels filter is exact is unverified: a chat it returns without my label is dropped."""
    d = k2f_desk()
    real = d.chats
    d.chats = lambda label, status: real(None, status)  # a Chatwoot that ignores the filter
    rows = inbox.queue(d, labels=[K2F], every=False, show="all")
    assert 51 not in [r["id"] for r in rows]
    assert {r["id"] for r in rows} == {41, 42, 43, 44}


def test_the_same_chat_in_two_of_my_classes_is_listed_once():
    d = k2f_desk()
    d.convs[41]["labels"].append(K2G)
    rows = inbox.queue(d, labels=[K2F, K2G], every=False, show="all")
    assert [r["id"] for r in rows].count(41) == 1


@pytest.mark.parametrize("name", [None, "", "+91 90000 00101", "919000000101", "(900) 000-0101"])
def test_no_phone_number_anywhere_in_the_queue_or_a_ticket(name):
    d = FakeChat(
        [conv(41, [K2F], "open", msg(1, 0, "Late", T0), name=name, phone="+919000000101")],
        {41: [msg(1, 0, "Late", T0, name=name)]},
    )
    d.convs[41]["meta"]["sender"]["email"] = None
    shown = json.dumps(
        [
            inbox.queue(d, labels=[K2F], every=False, show="all"),
            inbox.ticket(d, 41, labels=[K2F], every=False),
        ]
    )
    assert PHONE_DIGITS not in shown.replace(" ", "").replace("-", "").replace("(", "").replace(")", "")
    assert "phone" not in shown
    assert inbox.queue(d, labels=[K2F], every=False, show="all")[0]["who"] == "A parent"


def test_put_in_class_is_refused_without_every_before_any_call():
    d = k2f_desk()
    with pytest.raises(PermissionError):
        inbox.put_in_class(d, 51, K2F, every=False)
    with pytest.raises(PermissionError):
        inbox.put_in_class(d, 41, K2F, every=False)
    assert d.calls == []


def test_put_in_class_takes_only_a_class_label():
    d = k2f_desk()
    for wrong in ("grievance", "class-", "", "K2F"):
        with pytest.raises(ValueError):
            inbox.put_in_class(d, 41, wrong, every=True)
    assert writes(d) == []


@pytest.mark.parametrize("switch", [None, "", "off", "yes", "1", "true", "o n"])
def test_sending_is_off_unless_the_switch_says_on(switch):
    env = {} if switch is None else {"DESK_SEND": switch}
    d = k2f_desk()
    got = inbox.answer(d, 41, "Noted", labels=[K2F], every=False, as_note=False, signer="Asha", env=env)
    assert got == {"as": "note", "why": "sending_off"}
    assert [c[3] for c in d.calls if c[0] == "send"] == [True]


@pytest.mark.parametrize("switch", ["on", " ON ", "On"])
def test_sending_on_is_the_routers_rule(switch):
    assert inbox.sending_on({"DESK_SEND": switch}) is True


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", "k")
    fake = k2f_desk()
    app.dependency_overrides[desk.get_chat] = lambda: fake
    try:
        with TestClient(app, headers={"X-Engine-Key": "k"}) as c:
            c.fake = fake
            yield c
    finally:
        app.dependency_overrides.clear()


def test_the_routes_refuse_another_class_for_every_door(client):
    nope = "This ticket is not from a class you teach today: nothing is shown."
    for got in (
        client.get("/desk/chats/51", params={"labels": K2F}),
        client.post("/desk/chats/51/answer", json={"labels": [K2F], "text": "hi", "signer": "Asha"}),
        client.post("/desk/chats/51/close", json={"labels": [K2F]}),
    ):
        assert got.status_code == 404 and got.json()["detail"] == nope
    assert writes(client.fake) == []
    put = client.post("/desk/chats/60/class", json={"label": K2F})
    assert put.status_code == 403
    assert put.json()["detail"] == "Only the coordinator or the head puts a chat in a class."


def test_the_routes_need_the_engines_key(client):
    assert (
        client.get("/desk/chats", params={"labels": K2F}, headers={"X-Engine-Key": "wrong"}).status_code
        == 401
    )


def test_a_desk_not_set_up_says_so(monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", "k")
    for name in chatwoot.ENV:
        monkeypatch.delenv(name, raising=False)
    app.dependency_overrides.clear()
    with TestClient(app, headers={"X-Engine-Key": "k"}) as c:
        got = c.get("/desk/chats", params={"labels": K2F})
    assert got.status_code == 503 and got.json()["detail"] == "The WhatsApp desk is not set up yet."
