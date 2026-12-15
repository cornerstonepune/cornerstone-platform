"""The tickets' story (engine/desk/tickets.py, the webhook's `message_created` and the desk's answer, close and class,
ADR 0233 items 5-6), against the local database and a faked Chatwoot. Every name and word is made up."""

import datetime as dt
import hashlib
import hmac
import json
import os
import time

import psycopg
import pytest
from fastapi.testclient import TestClient

from engine.core import db
from engine.desk import escalate, router, tickets
from tests import ticket_rows as tr
from tests.test_desk_inbox import K2F, conv, k2f_desk, msg

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

SECRET = "made-up-webhook-secret"


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = tr.a_ticket_school(c)
        monkeypatch.setenv("TENANT_SLUG", s["slug"])
        monkeypatch.setenv(router.SECRET_ENV, SECRET)
        monkeypatch.setenv("ENGINE_KEY", "k")
        monkeypatch.delenv(router.SEND_ENV, raising=False)
        yield s
        c.rollback()


def wrote(s, conversation, labels, at=tr.NOW):
    return tickets.parent_wrote(s["c"], s["tenant"], tr.Labels({conversation: labels}), conversation, at)


def utc(value: dt.datetime) -> dt.datetime:
    return value.astimezone(dt.UTC)


def test_a_first_message_opens_a_ticket_from_the_chats_labels(school):
    assert wrote(school, 5001, ["transport", K2F]) == "opened"
    t = tr.the_ticket(school, 5001)
    assert (t["source"], t["type_code"], t["level"], t["class_label"], t["state"]) == (
        "whatsapp", "transport", 2, K2F, "open"
    )  # fmt: skip
    assert utc(t["reply_due"]) == dt.datetime(
        2027, 3, 2, 4, 0, tzinfo=dt.UTC
    )  # 600 school minutes from Monday 09:30
    assert tr.events(school, t["id"]) == ["opened"]


def test_an_urgent_topic_is_due_in_an_hour_on_the_always_clock(school):
    wrote(school, 5002, ["grievance", K2F])
    t = tr.the_ticket(school, 5002)
    assert t["level"] == 4 and utc(t["reply_due"]) == tr.NOW + dt.timedelta(hours=1)
    late = tr.NOW.replace(hour=20)  # 01:30 at night in Pune: the always clock does not wait for morning
    wrote(school, 5003, ["grievance"], late)
    assert utc(tr.the_ticket(school, 5003)["reply_due"]) == late + dt.timedelta(hours=1)


def test_a_chat_with_no_topic_takes_the_default_level_and_no_class_is_the_offices(school):
    wrote(school, 5004, [])
    t = tr.the_ticket(school, 5004)
    assert (t["type_code"], t["level"], t["class_label"]) == (None, 2, None)
    school["c"].execute(
        "insert into config (tenant_id, key, value, description) values (%s, 'tickets.default_level', '3', 'test')"
        " on conflict (tenant_id, key) do update set value = '3'",
        (school["tenant"],),
    )
    wrote(school, 5005, [])
    assert tr.the_ticket(school, 5005)["level"] == 3
    wrote(
        school, 5006, ["not-a-topic", "class-"]
    )  # a label that is no type, and an empty class label, are nothing
    t = tr.the_ticket(school, 5006)
    assert (t["type_code"], t["class_label"]) == (None, None)


def test_a_second_message_adds_one_line_to_the_story_and_nothing_else(school):
    wrote(school, 5001, ["transport", K2F])
    first = tr.the_ticket(school, 5001)
    assert wrote(school, 5001, ["transport", K2F], tr.NOW + dt.timedelta(minutes=5)) == "parent_wrote"
    t = tr.the_ticket(school, 5001)
    assert t["id"] == first["id"] and t["reply_due"] == first["reply_due"]
    assert tr.events(school, t["id"]) == ["opened", "parent_wrote"]
    n = school["c"].execute("select count(*) as n from ticket where conversation = 5001").fetchone()["n"]
    assert n == 1


def test_a_chat_labelled_after_its_ticket_opened_gives_the_ticket_its_class(school):
    wrote(school, 5001, [])  # the first message beat the router's label
    assert tr.the_ticket(school, 5001)["class_label"] is None
    wrote(school, 5001, [K2F], tr.NOW + dt.timedelta(minutes=1))
    assert tr.the_ticket(school, 5001)["class_label"] == K2F


def test_a_parent_writing_again_after_a_reply_starts_the_wait_again(school):
    c, t = school["c"], school["tenant"]
    wrote(school, 5001, ["transport"])
    assert tickets.replied(c, t, 5001, "Asha (K2 F educator)", tr.NOW + dt.timedelta(hours=1)) is True
    assert tr.the_ticket(school, 5001)["replied_at"] is not None
    later = tr.NOW + dt.timedelta(days=1, hours=1)
    assert wrote(school, 5001, ["transport"], later) == "parent_wrote"
    row = tr.the_ticket(school, 5001)
    assert row["replied_at"] is None and row["state"] == "open"
    assert utc(row["reply_due"]) == dt.datetime(
        2027, 3, 3, 5, 0, tzinfo=dt.UTC
    )  # Tuesday 10:30 + 10 school hours = Wednesday 10:30
    assert tr.events(school, row["id"]) == ["opened", "replied", "parent_wrote"]


def test_a_chat_resolved_in_the_last_three_days_reopens_a_level_higher(school):
    c, t = school["c"], school["tenant"]
    wrote(school, 5001, ["transport"])
    assert tickets.resolved(c, t, 5001, "Asha", tr.NOW + dt.timedelta(hours=2)) is True
    row = tr.the_ticket(school, 5001)
    assert row["state"] == "resolved" and row["resolved_at"] is not None
    two_days = row["resolved_at"] + dt.timedelta(days=2)
    assert wrote(school, 5001, ["transport"], two_days) == "reopened"
    again = tr.the_ticket(school, 5001)
    assert again["id"] == row["id"] and again["state"] == "open" and again["level"] == 3
    assert again["resolved_at"] is None and again["replied_at"] is None and again["reply_due"] > two_days
    assert tr.events(school, row["id"]) == ["opened", "resolved", "reopened"]
    assert tr.levels(school, row["id"]) == [
        ("opened", 2),
        ("resolved", None),
        ("reopened", 3),
    ]  # each says the level it left


def test_a_level_never_reopens_above_four(school):
    wrote(school, 5002, ["grievance"])
    tickets.resolved(school["c"], school["tenant"], 5002, "Asha", tr.NOW + dt.timedelta(hours=2))
    row = tr.the_ticket(school, 5002)
    assert wrote(school, 5002, [], row["resolved_at"] + dt.timedelta(hours=1)) == "reopened"
    assert tr.the_ticket(school, 5002)["level"] == 4


def test_a_chat_resolved_longer_ago_opens_a_new_ticket(school):
    wrote(school, 5001, ["transport"])
    tickets.resolved(school["c"], school["tenant"], 5001, "Asha", tr.NOW + dt.timedelta(hours=2))
    old = tr.the_ticket(school, 5001)
    got = wrote(school, 5001, ["events"], old["resolved_at"] + dt.timedelta(days=3, minutes=1))
    assert got == "opened"
    new = tr.the_ticket(school, 5001)
    assert new["id"] != old["id"] and new["level"] == 1 and new["state"] == "open"
    assert (
        school["c"].execute("select state from ticket where id = %s", (old["id"],)).fetchone()["state"]
        == "resolved"
    )


def test_a_reply_is_recorded_each_time_but_replied_at_keeps_the_first(school):
    c, t = school["c"], school["tenant"]
    assert tickets.replied(c, t, 5001, "Asha") is False  # no ticket for this chat: nothing to record
    wrote(school, 5001, ["transport"])
    assert tickets.replied(c, t, 5001, "Asha", tr.NOW + dt.timedelta(hours=1))
    assert tickets.replied(c, t, 5001, "Ravi", tr.NOW + dt.timedelta(hours=2))
    row = tr.the_ticket(school, 5001)
    assert tr.events(school, row["id"]) == ["opened", "replied", "replied"]
    assert utc(row["replied_at"]) == tr.NOW + dt.timedelta(
        hours=1
    )  # the first answer's moment, not the second's
    actors = c.execute(
        "select actor from ticket_event where ticket_id = %s and kind = 'replied' order by at, created_at",
        (row["id"],),
    ).fetchall()
    assert {a["actor"] for a in actors} == {"Asha", "Ravi"}
    assert tickets.resolved(c, t, 5999, "Asha") is False


def test_a_message_names_only_a_parents_own_words():
    ok = {"event": "message_created", "id": 9, "message_type": "incoming", "conversation": {"id": 5}}
    assert tickets.message(ok) == (9, 5)
    assert tickets.message({**ok, "message_type": 0}) == (9, 5)
    for bad in (
        {**ok, "message_type": "outgoing"},
        {**ok, "message_type": 1},
        {**ok, "message_type": 2},
        {**ok, "private": True},
        {**ok, "conversation": None},
        {**ok, "conversation": {"id": "5"}},
        {**ok, "id": True},
        {"event": "message_created"},
    ):
        assert tickets.message(bad) is None


# --- the webhook and the desk's routes ---------------------------------------------------------------------------------


@pytest.fixture
def client(school):
    from engine.api import deps
    from engine.api.app import app
    from engine.api.routes import desk as desk_routes

    inbox_chat = k2f_desk()  # one fake answers both the webhook's and the desk's calls
    for cid, labels in ((6001, ["transport", K2F]), (6002, ["grievance", K2F])):
        inbox_chat.convs[cid] = conv(cid, labels, "open", msg(cid, 0, "Made-up words", 1_700_000_000))
    app.dependency_overrides[deps.get_conn] = lambda: school["c"]
    app.dependency_overrides[desk_routes.get_desk_conn] = lambda: school["c"]
    app.dependency_overrides[desk_routes.get_chat] = lambda: inbox_chat
    try:
        with TestClient(app, headers={"X-Engine-Key": "k"}) as cl:
            cl.inbox = inbox_chat
            yield cl
    finally:
        app.dependency_overrides.clear()


def message_event(mid, conv_id, **over) -> bytes:
    body = {
        "event": "message_created",
        "id": mid,
        "message_type": "incoming",
        "private": False,
        "content": "Made-up words",
        "conversation": {"id": conv_id},
        **over,
    }
    return json.dumps(body).encode()


def post(client, body: bytes, secret: str = SECRET):
    ts = str(int(time.time()))
    sig = "sha256=" + hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    return client.post(
        "/desk/chatwoot",
        content=body,
        headers={"X-Chatwoot-Signature": sig, "X-Chatwoot-Timestamp": ts, "Content-Type": "application/json"},
    )


def test_a_signed_parent_message_opens_one_ticket_and_a_retry_changes_nothing(school, client):
    assert post(client, message_event(7001, 6001)).json() == {"ticket": "opened"}
    t = tr.the_ticket(school, 6001)
    assert (t["level"], t["class_label"], t["type_code"]) == (2, K2F, "transport")
    assert post(client, message_event(7001, 6001)).json() == {"ticket": "opened"}  # Chatwoot sent it twice
    assert tr.events(school, t["id"]) == ["opened"]
    assert post(client, message_event(7002, 6001)).json() == {"ticket": "parent_wrote"}
    assert tr.events(school, t["id"]) == ["opened", "parent_wrote"]


def test_a_staff_note_an_outgoing_message_and_an_activity_open_nothing(school, client):
    for over in (
        {"private": True},
        {"message_type": "outgoing"},
        {"message_type": "activity"},
        {"conversation": {}},
    ):
        assert post(client, message_event(7100, 6001, **over)).json() == {"routed": "ignored"}
    assert post(client, b'{"event": "message_created"}').json() == {"routed": "ignored"}
    n = (
        school["c"]
        .execute("select count(*) as n from ticket where tenant_id = %s", (school["tenant"],))
        .fetchone()
    )
    assert n["n"] == 0


def test_a_message_not_signed_by_the_schools_chatwoot_opens_nothing(school, client):
    assert post(client, message_event(7200, 6001), secret="guessed").status_code == 401
    assert school["c"].execute("select count(*) as n from ticket").fetchone()["n"] == 0


def test_the_desks_answer_records_replied_but_a_note_for_staff_does_not(school, client):
    tickets.parent_wrote(
        school["c"], school["tenant"], client.inbox, 41, tickets.utc_now() - dt.timedelta(hours=1)
    )
    ask = {"labels": [K2F], "text": "Noted", "signer": "Asha (K2 F educator)", "note": True}
    assert client.post("/desk/chats/41/answer", json=ask).json() == {"as": "note", "why": "asked"}
    t = tr.the_ticket(school, 41)
    assert t["replied_at"] is None and tr.events(school, t["id"]) == ["opened"]
    got = client.post("/desk/chats/41/answer", json={**ask, "note": False})
    assert got.json() == {"as": "note", "why": "sending_off"}  # sending is off, so a note: still an answer
    t = tr.the_ticket(school, 41)
    assert t["replied_at"] is not None and tr.events(school, t["id"]) == ["opened", "replied"]


def test_the_desks_close_resolves_the_ticket_and_names_who(school, client):
    tickets.parent_wrote(
        school["c"], school["tenant"], client.inbox, 41, tickets.utc_now() - dt.timedelta(hours=1)
    )
    assert client.post("/desk/chats/41/close", json={"labels": [K2F], "signer": "Asha"}).status_code == 200
    t = tr.the_ticket(school, 41)
    assert t["state"] == "resolved"
    who = (
        school["c"]
        .execute("select actor from ticket_event where ticket_id = %s and kind = 'resolved'", (t["id"],))
        .fetchone()
    )
    assert who["actor"] == "Asha"


def test_a_close_with_no_signer_says_desk_and_a_refused_close_records_nothing(school, client):
    tickets.parent_wrote(
        school["c"], school["tenant"], client.inbox, 41, tickets.utc_now() - dt.timedelta(hours=1)
    )
    tickets.parent_wrote(
        school["c"], school["tenant"], client.inbox, 51, tickets.utc_now() - dt.timedelta(hours=1)
    )
    assert (
        client.post("/desk/chats/51/close", json={"labels": [K2F]}).status_code == 404
    )  # another class's chat
    assert tr.the_ticket(school, 51)["state"] == "open"
    client.post("/desk/chats/41/close", json={"labels": [K2F]})
    who = school["c"].execute("select actor from ticket_event where kind = 'resolved'").fetchone()
    assert who["actor"] == "desk"


def test_putting_a_chat_in_a_class_moves_its_open_ticket(school, client):
    tickets.parent_wrote(
        school["c"], school["tenant"], client.inbox, 41, tickets.utc_now() - dt.timedelta(hours=1)
    )
    got = client.post("/desk/chats/41/class", json={"every": True, "label": "class-k2-g"})
    assert got.status_code == 200
    assert tr.the_ticket(school, 41)["class_label"] == "class-k2-g"


def test_a_ticket_that_cannot_be_recorded_never_undoes_an_answer(school, client):
    from engine.api import deps
    from engine.api.app import app
    from engine.api.routes import desk as desk_routes

    class Broken:
        def transaction(self):
            raise psycopg.OperationalError("the database went away")

    app.dependency_overrides[desk_routes.get_desk_conn] = lambda: Broken()
    ask = {"labels": [K2F], "text": "Noted", "signer": "Asha"}
    assert client.post("/desk/chats/41/answer", json=ask).json() == {"as": "note", "why": "sending_off"}
    assert client.post("/desk/chats/41/close", json={"labels": [K2F]}).status_code == 200
    assert deps.get_conn in app.dependency_overrides


def test_with_no_database_the_desk_still_answers(monkeypatch):
    from engine.api.routes import desk as desk_routes

    monkeypatch.delenv("DATABASE_URL")
    assert list(desk_routes.get_desk_conn()) == [None]
    desk_routes._story(None, lambda c, t: pytest.fail("nothing to record on"))


# --- a number that is no parent's, and chats from before tickets (ADR 0236) --------------------------------------------


def test_a_message_from_a_number_that_is_no_parents_opens_an_admissions_ticket_at_the_usual_level(
    school, client
):
    client.inbox.convs[6100] = conv(6100, [], "open", msg(1, 0, "Made-up enquiry", 1_700_000_000))
    stranger = {"sender": {"phone_number": "+91 91111 11111"}}
    assert post(client, message_event(7300, 6100, **stranger)).json() == {"ticket": "opened"}
    t = tr.the_ticket(school, 6100)
    assert (t["type_code"], t["level"], t["class_label"]) == (
        "admissions",
        2,
        None,
    )  # admissions is 1; the usual is 2
    # a parent's own number with no topic label stays not sorted, at the school's starting level
    client.inbox.convs[6101] = conv(6101, [], "open", msg(2, 0, "Made-up words", 1_700_000_000))
    parent = {"sender": {"phone_number": "+91 90000 00101"}}
    assert post(client, message_event(7301, 6101, **parent)).json() == {"ticket": "opened"}
    assert tr.the_ticket(school, 6101)["type_code"] is None
    # no number in the event at all: nothing is guessed
    client.inbox.convs[6102] = conv(6102, [], "open", msg(3, 0, "Made-up words", 1_700_000_000))
    assert post(client, message_event(7302, 6102)).json() == {"ticket": "opened"}
    assert tr.the_ticket(school, 6102)["type_code"] is None


def test_the_number_is_read_from_the_sender_the_chat_or_its_whatsapp_id():
    assert tickets.sender_phone({"sender": {"phone_number": "+911"}}) == "+911"
    assert tickets.sender_phone({"conversation": {"meta": {"sender": {"phone_number": "+912"}}}}) == "+912"
    assert tickets.sender_phone({"conversation": {"contact_inbox": {"source_id": "913"}}}) == "913"
    assert tickets.sender_phone({"sender": "x", "conversation": []}) is None


def test_waiting_chats_with_no_ticket_are_adopted_at_the_parents_message_time_once(school):
    s, c = school, school["c"]
    chat = k2f_desk()
    chat.convs[60] = conv(60, [], "open", msg(6, 0, "Made-up enquiry", 1_700_000_000), phone="+919111111111")
    chat.convs[61] = conv(61, [K2F], "open", msg(7, 0, "Made-up note", 1_700_000_000, private=True))
    now = dt.datetime.fromtimestamp(1_700_000_000 + 600, dt.UTC)
    assert tickets.adopt(c, s["tenant"], chat, now) == 4  # 41, 42, 51 and the newcomer 60
    got = {
        r["conversation"]: r
        for r in c.execute(
            "select conversation, type_code, level, class_label, opened_at from ticket where tenant_id = %s",
            (s["tenant"],),
        ).fetchall()
    }
    assert set(got) == {41, 42, 51, 60}  # 43: the school spoke last; 44: resolved; 61: a note last
    assert (got[41]["type_code"], got[41]["level"]) == ("grievance", 4)
    # a stranger is admissions, but never below the school's usual level (it may be a parent on another phone)
    assert (got[60]["type_code"], got[60]["level"], got[60]["class_label"]) == ("admissions", 2, None)
    assert got[60]["opened_at"] == dt.datetime.fromtimestamp(1_700_000_000, dt.UTC)
    assert tickets.adopt(c, s["tenant"], chat, now) == 0  # each once
    c.execute(
        "update ticket set state = 'resolved', resolved_at = %s where tenant_id = %s and conversation = 60",
        (now, s["tenant"]),
    )
    assert tickets.adopt(c, s["tenant"], chat, now) == 0  # closed after the message: answered, not waiting


def test_an_adopted_old_chat_is_not_closed_as_quiet_by_the_next_tick(school):
    s, c = school, school["c"]
    chat = k2f_desk()
    old = 1_700_000_000
    chat.convs = {70: conv(70, [], "open", msg(8, 0, "Made-up enquiry", old), phone="+919111111171")}
    now = dt.datetime.fromtimestamp(old, dt.UTC) + dt.timedelta(days=10)
    assert tickets.adopt(c, s["tenant"], chat, now) == 1
    escalate.tick(c, s["tenant"], now + dt.timedelta(minutes=1), tr.FakeMail(), "https://site.example.test")
    t = c.execute(
        "select state, opened_at from ticket where tenant_id = %s and conversation = 70", (s["tenant"],)
    ).fetchone()
    assert t["state"] == "open"  # quiet days count from the adoption, not from the old message
    assert t["opened_at"] == dt.datetime.fromtimestamp(old, dt.UTC)  # its wait is still the parent's
