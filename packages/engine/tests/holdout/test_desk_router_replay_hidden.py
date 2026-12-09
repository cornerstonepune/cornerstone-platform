"""Hidden (the router, ADR 0164 items 1, 2): a malformed signature is a refusal that touches nothing; a chat is routed
once however often Chatwoot sends it; the record of a routing holds no phone. Fake Chatwoot; rows rolled back."""

import json
import os
import time

import pytest

from engine.desk import router
from tests import test_desk_router as rt
from tests.test_desk_router import SIGN_IN, FakeChat, event, links, post

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


school = rt.school  # the visible file's fixtures, shared
client = rt.client


@pytest.fixture
def chat():
    return FakeChat(["absence"])


def runs(s):
    return (
        s["c"]
        .execute(
            "select request, result from flow_run where tenant_id = %s and flow = %s",
            (s["tenant"], router.ROUTE_FLOW),
        )
        .fetchall()
    )


def test_a_non_ascii_signature_writes_nothing(school, client, chat):
    got = client.post(
        "/desk/chatwoot",
        content=event("+91 90000 00101"),
        headers={
            "X-Chatwoot-Signature": ("sha256=" + "ü" * 3).encode(),
            "X-Chatwoot-Timestamp": str(int(time.time())),
        },
    )
    assert got.status_code == 401
    assert chat.calls == [] and links(school) == [] and runs(school) == []


def test_an_unsigned_replay_writes_no_routing_record(school, client, chat):
    assert post(client, event("+91 90000 00101"), secret="guessed").status_code == 401
    assert runs(school) == []


def test_an_ignored_event_writes_no_routing_record(school, client, chat):
    assert post(client, event("+91 90000 00101", "message_created")).json() == {"routed": "ignored"}
    assert runs(school) == []


def test_three_arrivals_send_one_link(school, client, chat, monkeypatch):
    monkeypatch.setenv(router.SEND_ENV, "on")
    monkeypatch.setenv(router.SIGN_IN_ENV, SIGN_IN)
    body = event("+91 90000 00101")
    answers = {json.dumps(post(client, body).json()) for _ in range(3)}
    assert answers == {json.dumps({"routed": "class"})}
    assert len(chat.sent()) == 1 and len(links(school)) == 1


def test_two_chats_of_one_parent_each_route(school, client, chat):
    one = json.loads(event("+91 90000 00101"))
    two = dict(one, id=42)
    assert post(client, json.dumps(one).encode()).json() == {"routed": "class"}
    assert post(client, json.dumps(two).encode()).json() == {"routed": "class"}
    assert {c[1] for c in chat.calls if c[0] == "set_labels"} == {41, 42}


def test_the_routing_record_holds_no_phone(school, client, chat):
    post(client, event("+91 90000 00101"))
    (run,) = runs(school)
    text = json.dumps(run["request"]) + json.dumps(run["result"])
    assert "9000000101" not in text and "Made Up" not in text
    assert run["request"] == {"conversation": 41}
