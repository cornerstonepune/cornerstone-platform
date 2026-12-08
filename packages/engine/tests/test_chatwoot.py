"""The Chatwoot adapter (engine/adapters/chatwoot.py, #1075, ADR 0147) against a stub, never a live Chatwoot. The stub
answers with the fields Chatwoot's API reference documents; every number and word is made up."""

import json

import httpx
import pytest

from engine.adapters import chatwoot

BASE = "https://desk.example.test"
ACC = "/api/v1/accounts/7"


def stub(routes: dict, seen: list):
    """`routes`: (method, path) → (status, body). Every request is kept in `seen`."""

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        status, body = routes.get((request.method, request.url.path), (404, {"error": "no"}))
        return httpx.Response(status, json=body)

    return httpx.Client(transport=httpx.MockTransport(answer))


def desk(routes: dict, seen: list) -> chatwoot.Chatwoot:
    return chatwoot.Chatwoot(BASE, 7, "tok-1", 3, stub(routes, seen))


def body(req: httpx.Request) -> dict:
    return json.loads(req.content)


def test_from_env_reads_four_variables_and_names_a_missing_one(monkeypatch):
    for k, v in zip(chatwoot.ENV, (BASE + "/", "7", "tok-1", "3"), strict=True):
        monkeypatch.setenv(k, v)
    got = chatwoot.Chatwoot.from_env()
    assert (got.base_url, got.account_id, got.token, got.inbox_id) == (BASE, 7, "tok-1", 3)
    monkeypatch.setenv("CHATWOOT_API_TOKEN", "")
    with pytest.raises(chatwoot.ChatwootError, match="CHATWOOT_API_TOKEN is not set"):
        chatwoot.Chatwoot.from_env()


def test_labels_are_read_then_set_whole_and_a_team_is_assigned():
    seen: list = []
    path = f"{ACC}/conversations/41"
    d = desk(
        {
            ("GET", f"{path}/labels"): (200, {"payload": ["absence"]}),
            ("POST", f"{path}/labels"): (200, {"payload": ["absence", "class-k2-f"]}),
            ("POST", f"{path}/assignments"): (200, {"id": 5}),
        },
        seen,
    )
    assert d.labels(41) == ["absence"]
    d.set_labels(41, ["absence", "class-k2-f"])
    d.assign_team(41, 9)
    assert [(r.method, r.url.path) for r in seen] == [
        ("GET", f"{path}/labels"),
        ("POST", f"{path}/labels"),
        ("POST", f"{path}/assignments"),
    ]
    assert all(r.headers["api_access_token"] == "tok-1" for r in seen)
    assert all("authorization" not in r.headers for r in seen)
    assert body(seen[1]) == {"labels": ["absence", "class-k2-f"]}
    assert body(seen[2]) == {"team_id": 9}


def test_a_message_and_a_private_note():
    seen: list = []
    d = desk({("POST", f"{ACC}/conversations/41/messages"): (200, {"id": 1})}, seen)
    d.send(41, "Hello", private=False)
    d.send(41, "For the office", private=True)
    assert [body(r) for r in seen] == [
        {"content": "Hello", "message_type": "outgoing", "private": False},
        {"content": "For the office", "message_type": "outgoing", "private": True},
    ]


CONTACT = {
    "payload": [
        {"id": 50, "phone_number": "+15550000000", "contact_inboxes": []},
        {
            "id": 51,
            "phone_number": "+91 90000 00101",
            "contact_inboxes": [
                {"source_id": "other", "inbox": {"id": 8}},
                {"source_id": "919000000101", "inbox": {"id": 3}},
            ],
        },
    ]
}


def test_a_parents_open_chat_in_the_schools_inbox_is_found():
    seen: list = []
    chats = {
        "payload": [
            {"id": 60, "inbox_id": 3, "status": "open"},
            {"id": 61, "inbox_id": 3, "status": "resolved"},
            {"id": 62, "inbox_id": 8, "status": "open"},
        ]
    }
    d = desk(
        {
            ("GET", f"{ACC}/contacts/search"): (200, CONTACT),
            ("GET", f"{ACC}/contacts/51/conversations"): (200, chats),
        },
        seen,
    )
    assert d.find_conversation("9000000101") == 60
    assert seen[0].url.params["q"] == "9000000101"
    assert all(r.method == "GET" for r in seen)


def test_with_no_chat_in_the_inbox_one_is_opened_without_a_message():
    seen: list = []
    d = desk(
        {
            ("GET", f"{ACC}/contacts/search"): (200, CONTACT),
            ("GET", f"{ACC}/contacts/51/conversations"): (200, {"payload": []}),
            ("POST", f"{ACC}/conversations"): (200, {"id": 77, "account_id": 7, "inbox_id": 3}),
        },
        seen,
    )
    assert d.find_conversation("9000000101") == 77
    assert body(seen[-1]) == {"source_id": "919000000101", "inbox_id": 3, "contact_id": 51}


def test_an_unknown_number_finds_nothing_and_opens_nothing():
    seen: list = []
    d = desk({("GET", f"{ACC}/contacts/search"): (200, CONTACT)}, seen)
    assert d.find_conversation("9999999999") is None
    assert [r.method for r in seen] == ["GET"]


def test_a_refusal_says_the_status_but_never_the_words_or_the_token():
    seen: list = []
    d = desk({("POST", f"{ACC}/conversations/41/messages"): (422, {"error": "Secret words"})}, seen)
    with pytest.raises(chatwoot.ChatwootError) as no:
        d.send(41, "Secret words 9000000101", private=False)
    assert "422" in str(no.value)
    assert (
        "Secret" not in str(no.value) and "9000000101" not in str(no.value) and "tok-1" not in str(no.value)
    )


def test_a_refusal_carries_its_status_and_no_answer_carries_none():
    d = desk({("POST", f"{ACC}/conversations/41/messages"): (401, {"error": "no"})}, [])
    with pytest.raises(chatwoot.ChatwootError) as no:
        d.send(41, "Hello", private=True)
    assert no.value.status == 401
    assert chatwoot.ChatwootError("chatwoot did not answer (ConnectError)").status is None
    assert str(chatwoot.ChatwootError("x", status=500)) == "x"
