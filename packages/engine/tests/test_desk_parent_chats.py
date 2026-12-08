"""GET /desk/parent-chats (#1274, ADR 0191): a parent's own WhatsApp chats and nothing the parent must not see, against a fake
Chatwoot in memory: no network, no database. Every name, number and word is made up."""

import pytest
from fastapi.testclient import TestClient

from engine.api.app import app
from engine.api.routes import desk
from tests.test_desk_inbox import T0, FakeChat, conv, msg

MINE, OTHER = "+919000000101", "+919000000102"


def desk_of_two():
    asked = msg(1, 0, "Will the bus change?", T0 - 7200)
    note = msg(2, 1, "Staff only: ask transport", T0 - 5400, private=True, name="Dev Dill")
    said = msg(3, 1, "From Monday it leaves at 3:40", T0 - 3600, name="Asha Almond")
    ring = msg(4, 2, "Chat assigned", T0 - 3000)
    hello = msg(5, 3, "Template: welcome", T0 - 2000)
    later = msg(6, 0, "Thank you", T0 - 100)
    return FakeChat(
        [
            conv(9, ["concern"], "open", said, phone=MINE),
            conv(8, [], "resolved", later, phone="+91 90000-00101"),
            conv(7, [], "open", asked, phone=OTHER),
        ],
        {9: [asked, note, said, ring, hello], 8: [later], 7: [msg(9, 0, "Not this family", T0, name="X")]},
    )


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", "k")
    fake = desk_of_two()
    app.dependency_overrides[desk.get_chat] = lambda: fake
    try:
        with TestClient(app, headers={"X-Engine-Key": "k"}) as c:
            yield c
    finally:
        app.dependency_overrides.clear()


def test_a_parent_reads_their_own_chats_without_notes_or_activity_or_another_number(client):
    got = client.get("/desk/parent-chats", params={"phone": "9000000101"})
    assert got.status_code == 200
    chats = got.json()
    assert [c["conversation"] for c in chats] == [8, 9]  # newest first; chat 7 is another number's
    assert [c["state"] for c in chats] == ["closed", "answered"]
    assert chats[1]["messages"] == [
        {"at": T0 - 7200, "from": "you", "text": "Will the bus change?"},
        {"at": T0 - 3600, "from": "school", "name": "Asha Almond", "text": "From Monday it leaves at 3:40"},
    ]
    for hidden in ("Staff only", "Dev Dill", "assigned", "Template", "Not this family"):
        assert hidden not in got.text


def test_the_last_word_is_the_parents_it_waits(client):
    app.dependency_overrides[desk.get_chat]().convs[9]["status"] = "open"
    fake = app.dependency_overrides[desk.get_chat]()
    fake.msgs[9].append(msg(10, 0, "Hello?", T0 - 10))
    got = client.get("/desk/parent-chats", params={"phone": "9000000101"}).json()
    assert [c["state"] for c in got] == ["waiting", "closed"]


@pytest.mark.parametrize("phone", ["", "12345", "+919000000101", "90000001ab"])
def test_no_ten_digit_phone_is_refused_before_chatwoot_is_asked(client, phone):
    fake = app.dependency_overrides[desk.get_chat]()
    assert client.get("/desk/parent-chats", params={"phone": phone}).status_code == 422
    assert fake.calls == []


def test_chatwoot_not_set_up_is_503(monkeypatch):
    for k in ("CHATWOOT_URL", "CHATWOOT_API_TOKEN", "CHATWOOT_ACCOUNT_ID", "CHATWOOT_INBOX_ID"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("ENGINE_KEY", "k")
    with TestClient(app, headers={"X-Engine-Key": "k"}) as c:
        assert c.get("/desk/parent-chats", params={"phone": "9000000101"}).status_code == 503
