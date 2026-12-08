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


class PagedChat(FakeChat):
    """A FakeChat whose messages come twenty a page, newest page first, as Chatwoot's `before=` gives them."""

    def messages(self, conversation, before=None):
        self.calls.append(("messages", conversation, before))
        every = sorted(self.msgs.get(conversation, []), key=lambda m: m["id"])
        older = [m for m in every if before is None or m["id"] < before]
        return older[-20:]


def many(n):
    return [
        msg(i, 0 if i % 2 else 1, f"line {i}", T0 - 10_000 + i, name="Asha Almond") for i in range(1, n + 1)
    ]


def test_a_long_chat_is_read_back_page_by_page_up_to_a_cap_and_says_older_is_on_whatsapp():
    for n, older, pages in ((45, False, 3), (200, True, 5)):
        long = many(n)
        fake = PagedChat([conv(9, [], "open", long[-1], phone=MINE)], {9: long})
        got = desk.inbox.parent_chats(fake, "9000000101")
        assert got[0]["older"] is older
        assert len([c for c in fake.calls if c[0] == "messages"]) == pages
        assert len(got[0]["messages"]) == min(n, 20 * pages)
        assert got[0]["messages"][-1]["text"] == f"line {n}"


def test_a_short_chat_is_one_call():
    fake = PagedChat([conv(9, [], "open", many(3)[-1], phone=MINE)], {9: many(3)})
    got = desk.inbox.parent_chats(fake, "9000000101")
    assert got[0]["older"] is False and fake.calls[-1] == ("messages", 9, None)
