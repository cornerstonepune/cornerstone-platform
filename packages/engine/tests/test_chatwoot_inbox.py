"""The Chatwoot adapter's inbox calls (engine/adapters/chatwoot.py, #1106, ADR 0150): list chats, read a chat and its
messages, open or resolve a chat. Against an httpx stub, never a live Chatwoot; every number and word is made up."""

import json

import httpx
import pytest

from engine.adapters import chatwoot

BASE = "https://desk.example.test"
ACC = "/api/v1/accounts/7"


def desk(answer, seen: list) -> chatwoot.Chatwoot:
    """`answer(request) -> (status, body)`; every request is kept in `seen`."""

    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        status, body = answer(request)
        return httpx.Response(status, json=body)

    return chatwoot.Chatwoot(BASE, 7, "tok-1", 3, httpx.Client(transport=httpx.MockTransport(handle)))


def page_of(n: int, start: int) -> dict:
    return {"data": {"meta": {"all_count": 99}, "payload": [{"id": start + i} for i in range(n)]}}


def test_chats_reads_pages_until_a_short_one_always_in_the_schools_inbox():
    seen: list = []
    sizes = {1: chatwoot.PAGE, 2: chatwoot.PAGE, 3: 4}

    def answer(req):
        assert (req.method, req.url.path) == ("GET", f"{ACC}/conversations")
        p = int(req.url.params["page"])
        return 200, page_of(sizes[p], 100 * p)

    got = desk(answer, seen).chats("class-k2-f", "open")
    assert [c["id"] for c in got] == (
        [100 + i for i in range(chatwoot.PAGE)]
        + [200 + i for i in range(chatwoot.PAGE)]
        + [300, 301, 302, 303]
    )
    assert [r.url.params["page"] for r in seen] == ["1", "2", "3"]
    for r in seen:
        assert r.url.params["status"] == "open"
        assert r.url.params["inbox_id"] == "3"
        assert r.url.params.get_list("labels[]") == ["class-k2-f"]
        assert r.headers["api_access_token"] == "tok-1"


def test_chats_of_the_whole_inbox_sends_no_label_and_stops_on_an_empty_page():
    seen: list = []
    got = desk(lambda r: (200, page_of(chatwoot.PAGE if r.url.params["page"] == "1" else 0, 0)), seen).chats(
        None, "all"
    )
    assert len(got) == chatwoot.PAGE
    assert len(seen) == 2
    assert all("labels[]" not in r.url.params for r in seen)
    assert all(r.url.params["inbox_id"] == "3" and r.url.params["status"] == "all" for r in seen)


def test_chats_never_reads_more_than_max_pages():
    seen: list = []
    got = desk(lambda r: (200, page_of(chatwoot.PAGE, 0)), seen).chats(None, "all")
    assert len(seen) == chatwoot.MAX_PAGES
    assert len(got) == chatwoot.PAGE * chatwoot.MAX_PAGES


def test_chats_refuses_an_unknown_status_before_calling():
    seen: list = []
    with pytest.raises(ValueError):
        desk(lambda r: (200, page_of(0, 0)), seen).chats(None, "closed")
    assert seen == []


def test_one_chat_and_its_messages_oldest_first():
    seen: list = []
    one = {
        "id": 41,
        "labels": ["class-k2-f"],
        "status": "open",
        "can_reply": True,
        "meta": {"sender": {"name": "R"}},
    }
    msgs = {
        "meta": {"labels": ["class-k2-f"]},
        "payload": [
            {"id": 9, "content": "later", "message_type": 1, "private": False, "created_at": 1700000200},
            {"id": 7, "content": "first", "message_type": 0, "private": False, "created_at": 1700000100},
            {
                "id": 8,
                "content": "same second",
                "message_type": 2,
                "private": False,
                "created_at": 1700000100,
            },
        ],
    }
    routes = {
        ("GET", f"{ACC}/conversations/41"): one,
        ("GET", f"{ACC}/conversations/41/messages"): msgs,
    }
    d = desk(lambda r: (200, routes[(r.method, r.url.path)]), seen)
    assert d.chat(41) == one
    assert [m["id"] for m in d.messages(41)] == [7, 8, 9]
    assert [(r.method, r.url.path) for r in seen] == [
        ("GET", f"{ACC}/conversations/41"),
        ("GET", f"{ACC}/conversations/41/messages"),
    ]


def test_set_status_opens_or_resolves_and_refuses_anything_else_before_calling():
    seen: list = []
    d = desk(lambda r: (200, {"payload": {"current_status": json.loads(r.content)["status"]}}), seen)
    d.set_status(41, "resolved")
    d.set_status(41, "open")
    assert [(r.method, r.url.path, json.loads(r.content)) for r in seen] == [
        ("POST", f"{ACC}/conversations/41/toggle_status", {"status": "resolved"}),
        ("POST", f"{ACC}/conversations/41/toggle_status", {"status": "open"}),
    ]
    for wrong in ("snoozed", "pending", "RESOLVED", ""):
        with pytest.raises(ValueError):
            d.set_status(41, wrong)
    assert len(seen) == 2


def test_a_refused_list_says_the_status_but_never_the_label_or_the_token():
    seen: list = []
    with pytest.raises(chatwoot.ChatwootError) as no:
        desk(lambda r: (401, {"error": "nope"}), seen).chats("class-k2-f", "open")
    assert "401" in str(no.value)
    assert "class-k2-f" not in str(no.value) and "tok-1" not in str(no.value)
