"""The Chatwoot router (engine/desk/router.py and `POST /desk/chatwoot`, ADR 0147 items 6, 8, 10, 11) with a fake
Chatwoot: no network. All rows are made up and rolled back."""

import datetime as dt
import hashlib
import hmac
import json
import os
import time

import pytest

from engine.core import db
from engine.desk import router
from tests import parent_desk_rows as desk

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

SECRET = "made-up-webhook-secret"
SIGN_IN = "https://site.example.test/login/parent/whatsapp"


class FakeChat:
    """Chatwoot as the router sees it; keeps every call."""

    def __init__(self, labels=None):
        self.calls: list[tuple] = []
        self.held = list(labels or [])

    def labels(self, conversation):
        self.calls.append(("labels", conversation))
        return list(self.held)

    def set_labels(self, conversation, labels):
        self.calls.append(("set_labels", conversation, list(labels)))

    def assign_team(self, conversation, team):
        self.calls.append(("assign_team", conversation, team))

    def send(self, conversation, text, *, private):
        self.calls.append(("send", conversation, text, private))

    def sent(self):
        return [c for c in self.calls if c[0] == "send"]


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = desk.a_desk_school(c)
        monkeypatch.setenv("TENANT_SLUG", s["slug"])
        monkeypatch.setenv(router.SECRET_ENV, SECRET)
        for name in (router.SEND_ENV, router.TEAMS_ENV, router.SIGN_IN_ENV):
            monkeypatch.delenv(name, raising=False)
        yield s
        c.rollback()


@pytest.fixture
def chat():
    return FakeChat(["absence"])


@pytest.fixture
def client(school, chat):
    from fastapi.testclient import TestClient

    from engine.api import deps
    from engine.api.app import app
    from engine.api.routes import desk as desk_routes

    app.dependency_overrides[deps.get_conn] = lambda: school["c"]
    app.dependency_overrides[desk_routes.get_chat] = lambda: chat
    try:
        with TestClient(app) as cl:
            yield cl
    finally:
        app.dependency_overrides.pop(deps.get_conn, None)
        app.dependency_overrides.pop(desk_routes.get_chat, None)


def event(phone: str, kind: str = "conversation_created") -> bytes:
    return json.dumps(
        {
            "event": kind,
            "id": 41,
            "inbox_id": 3,
            "meta": {"sender": {"id": 51, "name": "Made Up", "phone_number": phone}},
            "contact_inbox": {"source_id": phone.lstrip("+").replace(" ", "")},
        }
    ).encode()


def post(client, body: bytes, secret: str = SECRET, at: int | None = None):
    ts = str(int(time.time()) if at is None else at)
    sig = "sha256=" + hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    return client.post(
        "/desk/chatwoot",
        content=body,
        headers={"X-Chatwoot-Signature": sig, "X-Chatwoot-Timestamp": ts, "Content-Type": "application/json"},
    )


def links(s):
    return s["c"].execute("select * from parent_wa_link where tenant_id = %s", (s["tenant"],)).fetchall()


def test_an_indian_number_becomes_ten_digits_and_any_other_is_the_offices():
    assert router.ten_digits("+91 90000 00101") == "9000000101"
    assert router.ten_digits("919000000101") == "9000000101"
    assert router.ten_digits("9000000101") == "9000000101"
    assert router.ten_digits("+44 7700 900123") is None
    assert router.ten_digits("90000") is None
    assert router.ten_digits(None) is None


def test_a_class_label_holds_grade_and_section_only():
    assert router.class_label("K2", "F") == "class-k2-f"
    assert router.class_label("Grade 3", " B ") == "class-grade-3-b"


def test_a_parent_with_one_class_gets_the_class_label_and_its_team_and_nothing_is_sent_by_default(
    school, client, chat, monkeypatch
):
    monkeypatch.setenv(router.TEAMS_ENV, json.dumps({"class-k2-f": 4}))
    got = post(client, event("+91 90000 00101"))
    assert got.status_code == 200, got.text
    assert got.json() == {"routed": "class"}
    assert ("set_labels", 41, ["absence", "class-k2-f"]) in chat.calls
    assert ("assign_team", 41, 4) in chat.calls
    assert chat.sent() == []
    assert links(school) == []


def test_with_sending_on_the_parent_gets_a_one_time_link_and_only_its_hash_is_kept(
    school, client, chat, monkeypatch
):
    monkeypatch.setenv(router.SEND_ENV, "on")
    monkeypatch.setenv(router.SIGN_IN_ENV, SIGN_IN)
    assert post(client, event("+91 90000 00101")).json() == {"routed": "class"}
    ((_, conv, text, private),) = chat.sent()
    assert (conv, private) == (41, False)
    token = text.split(f"{SIGN_IN}?token=")[1].split()[0]
    (row,) = links(school)
    assert row["token_hash"] == hashlib.sha256(token.encode()).hexdigest()
    assert (row["parent_id"], row["used_at"]) == (school["a"]["parent"], None)
    assert "phone" not in row  # ADR 0164 item 8: a link keeps no phone
    assert row["expires_at"] - row["created_at"] <= dt.timedelta(minutes=10)


def test_a_parent_whose_child_has_no_class_is_left_for_the_office(school, client, chat):
    assert post(client, event("+919000000201")).json() == {"routed": "office"}
    assert not [c for c in chat.calls if c[0] in ("set_labels", "assign_team")]


def test_a_call_not_signed_with_the_schools_secret_is_refused_and_touches_nothing(school, client, chat):
    got = post(client, event("+91 90000 00101"), secret="guessed")
    assert got.status_code == 401
    assert chat.calls == [] and links(school) == []


def test_any_other_event_is_ignored(school, client, chat):
    assert post(client, event("+91 90000 00101", "message_created")).json() == {"routed": "ignored"}
    assert chat.calls == []


def test_a_signature_that_is_not_ascii_is_refused_not_a_crash(school, client, chat):
    body = event("+91 90000 00101")
    ts = str(int(time.time()))
    got = client.post(
        "/desk/chatwoot",
        content=body,
        headers={
            "X-Chatwoot-Signature": "sha256=é".encode(),
            "X-Chatwoot-Timestamp": ts,
            "Content-Type": "application/json",
        },
    )
    assert got.status_code == 401
    assert chat.calls == [] and links(school) == []
    assert router.signed(SECRET, ts, body, "sha256=é", float(ts)) is False


def test_the_same_chat_arriving_twice_is_routed_once(school, client, chat, monkeypatch):
    monkeypatch.setenv(router.SEND_ENV, "on")
    monkeypatch.setenv(router.SIGN_IN_ENV, SIGN_IN)
    body = event("+91 90000 00101")
    first = post(client, body)
    calls = len(chat.calls)
    again = post(client, body)
    assert first.json() == again.json() == {"routed": "class"}
    assert len(chat.calls) == calls
    assert len(chat.sent()) == 1 and len(links(school)) == 1
