"""Hidden tests for a parent's Messages tab (#1274, ADR 0191 item 2-3): what reaches a parent is only what the parent and
the school said to each other in the parent's own number's chats. A staff note, an activity line or a template never
leaves the engine; a number that differs by one digit, or only shares the last ten digits under another country code,
reads nothing; nothing is written to Chatwoot. No network, no database: the fake Chatwoot of tests/test_desk_inbox.py."""

import pytest
from fastapi.testclient import TestClient

from engine.api.app import app
from engine.api.routes import desk
from tests.test_desk_inbox import T0, FakeChat, conv, msg

SECRET = ("note-xyz", "activity-xyz", "template-xyz", "neighbour-xyz", "abroad-xyz", "Dev Dill")


def fake():
    said = msg(3, 1, "answer-ok", T0 - 60, name="Asha Almond")
    return FakeChat(
        [
            conv(1, ["concern"], "open", said, phone="+919000000101"),
            conv(2, [], "open", msg(5, 0, "neighbour-xyz", T0), phone="+919000000102"),
            conv(3, [], "open", msg(6, 0, "abroad-xyz", T0), phone="+449000000101"),
        ],
        {
            1: [
                msg(1, 0, "question-ok", T0 - 600),
                msg(2, 1, "note-xyz", T0 - 300, private=True, name="Dev Dill"),
                msg(7, 2, "activity-xyz", T0 - 200),
                msg(8, 3, "template-xyz", T0 - 100),
                said,
            ],
            2: [msg(5, 0, "neighbour-xyz", T0)],
            3: [msg(6, 0, "abroad-xyz", T0)],
        },
    )


@pytest.fixture
def got(monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", "k")
    f = fake()
    app.dependency_overrides[desk.get_chat] = lambda: f
    try:
        with TestClient(app, headers={"X-Engine-Key": "k"}) as c:
            yield c, f
    finally:
        app.dependency_overrides.clear()


def test_only_the_two_sides_of_the_parents_own_chat_reach_the_parent(got):
    c, f = got
    r = c.get("/desk/parent-chats", params={"phone": "9000000101"})
    assert r.status_code == 200
    assert "question-ok" in r.text and "answer-ok" in r.text
    for word in SECRET:
        assert word not in r.text
    assert [x["conversation"] for x in r.json()] == [1]


def test_reading_writes_nothing_to_chatwoot(got):
    c, f = got
    c.get("/desk/parent-chats", params={"phone": "9000000101"})
    assert [x for x in f.calls if x[0] in ("send", "set_status", "set_labels")] == []


def test_without_the_engine_key_nothing_is_read(got):
    c, f = got
    r = c.get("/desk/parent-chats", params={"phone": "9000000101"}, headers={"X-Engine-Key": "wrong"})
    assert r.status_code in (401, 403)
    assert "question-ok" not in r.text
