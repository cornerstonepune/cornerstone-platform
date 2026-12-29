"""Staff chat basics (supabase/migrations/20270521110000_chat_basics.sql, ADR 0261): reply, edit for 15 minutes, delete, seen-by,
search, mute, voice notes and the poll that notices an edit. Each door's refusals and rights; people and rows are made up and rolled
back."""

import base64
import datetime as dt
import os
import uuid

import psycopg.errors
import pytest
from psycopg.types.json import Jsonb

from engine.adapters import speech
from engine.core import db
from engine.work import nudges as n
from engine.work import runner
from tests import rows
from tests.test_work_nudges import school  # noqa: F401  (the fixture of the nudge tests)

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
REFUSED = psycopg.errors.RaiseException
WEBM = b"\x1a\x45\xdf\xa3 made-up voice note"


@pytest.fixture
def c():
    with db.connect() as conn:
        conn.execute("update config set value = '{\"roles\": \"all\"}' where key = 'work.on'")
        yield conn
        conn.rollback()


def person(c, role="educator", name="Placeholder Person", **kept):
    return rows.a_person(
        c, f"basics-{role}-{uuid.uuid4().hex[:6]}@cornerstone.test", name=name, role=role, **kept
    )


def as_(c, who):
    rows.asking_as(c, who)


def one(c, query, args=()):
    return c.execute(query, args).fetchone()


def refused(c, query, args, words):
    c.execute("savepoint s")
    with pytest.raises(REFUSED, match=words):
        c.execute(query, args)
    c.execute("rollback to savepoint s")


def direct(c, a, b):
    as_(c, a)
    return one(c, "select public.chat_direct(%s) as id", (b["ask_as"],))["id"]


def say(c, th, body, key=None, reply=None):
    return one(
        c,
        "select public.chat_send(%s, %s, '[]', '{}', %s, %s) as id",
        (th, body, key or uuid.uuid4().hex, reply),
    )["id"]


def line(c, th, m):
    return [r for r in c.execute("select * from public.chat_messages(%s, null, 100)", (th,)) if r["id"] == m][
        0
    ]


def stamp(c, th):
    return c.execute("select last_at, touched_at from chat_thread where id = %s", (th,)).fetchone()


# ------------------------------------------------------------------ reply


def test_a_reply_quotes_the_first_line_and_only_of_the_same_chat(c):
    a, b, other = person(c, "coordinator", "Asha Anise"), person(c), person(c)
    th = direct(c, a, b)
    first = say(c, th, "Bring the chart paper\nand the glue")
    as_(c, b)
    r = say(c, th, "Will do", reply=first)
    got = line(c, th, r)
    assert (got["reply_to"], got["reply_author"], got["reply_body"]) == (
        first,
        "Asha Anise",
        "Bring the chart paper",
    )
    # another chat's message cannot be replied to, nor one that is not there
    th2 = direct(c, b, other)
    refused(c, "select public.chat_send(%s, 'x', '[]', '{}', 'k9', %s)", (th2, first), "reply only")
    refused(c, "select public.chat_send(%s, 'x', '[]', '{}', 'k8', %s)", (th, uuid.uuid4()), "reply only")
    # the old five arguments still work
    assert one(c, "select public.chat_send(%s, 'old way', '[]', '{}', 'k7') as id", (th,))["id"] is not None
    # a deleted message is quoted as gone
    as_(c, a)
    c.execute("select public.chat_withdraw(%s)", (first,))
    got = line(c, th, r)
    assert got["reply_gone"] is True and got["reply_body"] == ""
    as_(c, b)
    refused(c, "select public.chat_send(%s, 'x', '[]', '{}', 'k6', %s)", (th, first), "reply only")


# ------------------------------------------------------------------ edit and delete


def test_an_edit_is_for_the_writer_for_15_minutes_and_keeps_the_old_words(c):
    a, b, out = person(c, "coordinator"), person(c), person(c)
    th = direct(c, a, b)
    m = say(c, th, "Meet at 9")
    before = stamp(c, th)
    c.execute("select public.chat_edit(%s, '  Meet at 10 ')", (m,))
    got = line(c, th, m)
    assert got["body"] == "Meet at 10" and got["edited_at"] is not None and got["edit_until"] is not None
    kept = one(c, "select edits from chat_message where id = %s", (m,))["edits"]
    assert [e["body"] for e in kept] == ["Meet at 9"]
    after = stamp(c, th)
    assert after["last_at"] == before["last_at"] and after["touched_at"] > (
        before["touched_at"] or dt.datetime.min.replace(tzinfo=dt.UTC)
    )
    # the poll sees it
    assert [
        r["thread_id"] for r in c.execute("select * from public.chat_since(%s)", (before["last_at"],))
    ] == [th]
    refused(c, "select public.chat_edit(%s, '   ')", (m,), "write something")
    refused(c, "select public.chat_edit(%s, %s)", (m, "x" * 4001), "too long")
    # someone else's message, and someone outside the chat
    as_(c, b)
    refused(c, "select public.chat_edit(%s, 'mine now')", (m,), "only your own")
    as_(c, out)
    refused(c, "select public.chat_edit(%s, 'hi')", (m,), "not found")
    # a quarter of an hour on, the window is shut
    as_(c, a)
    c.execute(
        "update chat_message set created_at = clock_timestamp() - interval '16 minutes' where id = %s", (m,)
    )
    refused(c, "select public.chat_edit(%s, 'late')", (m,), "15 minutes")
    assert line(c, th, m)["body"] == "Meet at 10"
    assert line(c, th, m)["edit_until"] is not None  # the line says until when; the door decides


def test_delete_is_the_writers_any_time_and_a_leaders_or_admins_in_a_room(c):
    lead, a, b, out = person(c, "coordinator"), person(c), person(c), person(c)
    th = direct(c, a, b)
    m = say(c, th, "Oops wrong chat")
    c.execute(
        "update chat_message set created_at = clock_timestamp() - interval '3 days' where id = %s", (m,)
    )
    as_(c, b)
    refused(c, "select public.chat_withdraw(%s)", (m,), "only your own")
    as_(c, out)
    refused(c, "select public.chat_withdraw(%s)", (m,), "not found")
    as_(c, a)
    before = stamp(c, th)
    c.execute("select public.chat_withdraw(%s)", (m,))
    got = line(c, th, m)
    assert got["withdrawn"] is True and got["body"] == "" and got["files"] == []
    assert stamp(c, th)["touched_at"] > (before["touched_at"] or dt.datetime.min.replace(tzinfo=dt.UTC))
    c.execute("select public.chat_withdraw(%s)", (m,))  # again: nothing more
    refused(c, "select public.chat_edit(%s, 'back')", (m,), "deleted")
    assert one(c, "select body, withdrawn_by from chat_message where id = %s", (m,))[
        "withdrawn_by"
    ] == uuid.UUID(a["ask_as"])
    # a room: its admin and a leader remove anyone's message, an ordinary member does not
    as_(c, lead)
    room = one(
        c, "select public.chat_room(null, 'Staff room', %s, '{}') as id", ([a["ask_as"], b["ask_as"]],)
    )["id"]
    as_(c, a)
    ma = say(c, room, "from a")
    as_(c, b)
    refused(c, "select public.chat_withdraw(%s)", (ma,), "only your own")
    as_(c, lead)
    c.execute("select public.chat_withdraw(%s)", (ma,))
    assert line(c, room, ma)["withdrawn"] is True
    # a leader may not remove a line of a direct chat they are not in
    as_(c, a)
    d = say(c, th, "private")
    as_(c, lead)
    refused(c, "select public.chat_withdraw(%s)", (d,), "not found")


def test_a_system_line_cannot_be_edited_or_deleted(c):
    a, b = person(c, "coordinator"), person(c)
    th = direct(c, a, b)
    m = say(c, th, "Make a task of this")
    one(c, "select public.task_add('A task', %s, null, null, null, false, %s) as id", (b["ask_as"], m))
    sys = one(c, "select id from chat_message where thread_id = %s and kind = 'system'", (th,))["id"]
    refused(c, "select public.chat_withdraw(%s)", (sys,), "cannot be deleted")
    refused(c, "select public.chat_edit(%s, 'x')", (sys,), "only your own")


# ------------------------------------------------------------------ seen by


def test_seen_counts_follow_who_has_read_and_a_class_chat_counts_its_teachers(c):
    klass = rows.a_class(c, "U261 Seen")
    me = person(c, "educator", "Meera Mint", classes=["U261 Seen"])
    t1, t2 = person(c, "educator", "Tara Thyme"), person(c, "educator", "Uma Umber")
    for who in (t1, t2):  # a class has one class educator; others hold it as cover
        c.execute(
            "insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, valid_from, granted_by)"
            " select tenant_id, id, 'cover_educator', %s, current_date - 1, 'test' from staff where id = %s",
            (klass, who["ask_as"]),
        )
    nobody = person(c)
    as_(c, me)
    th = one(c, "select public.chat_for('class', %s) as id", (klass,))["id"]
    assert th is not None
    m = say(c, th, "Parents' meeting on Friday")
    got = line(c, th, m)
    assert (got["seen_n"], got["seen_of"]) == (0, 2)  # the two others; not me, not someone outside the class
    as_(c, t1)
    c.execute("select public.chat_read(%s)", (th,))
    as_(c, me)
    assert (line(c, th, m)["seen_n"], line(c, th, m)["seen_of"]) == (1, 2)
    names = c.execute("select name, seen from public.chat_seen(%s)", (m,)).fetchall()
    assert [(r["name"], r["seen"]) for r in names] == [("Tara Thyme", True), ("Uma Umber", False)]
    # a message written after the read is not yet seen
    m2 = say(c, th, "And bring the forms")
    assert line(c, th, m2)["seen_n"] == 0
    # only for one's own message, and only inside the chat
    as_(c, t2)
    refused(c, "select * from public.chat_seen(%s)", (m,), "only your own")
    as_(c, nobody)
    refused(c, "select * from public.chat_seen(%s)", (m,), "not found")
    # others' lines carry no counts
    as_(c, t1)
    assert line(c, th, m)["seen_n"] is None and line(c, th, m)["seen_of"] is None


def test_reading_something_new_touches_the_thread_and_reading_nothing_does_not(c):
    a, b = person(c, "coordinator"), person(c)
    th = direct(c, a, b)
    say(c, th, "hello")
    as_(c, b)
    c.execute("select public.chat_read(%s)", (th,))
    first = stamp(c, th)["touched_at"]
    assert first is not None
    c.execute("select public.chat_read(%s)", (th,))
    assert stamp(c, th)["touched_at"] == first


# ------------------------------------------------------------------ search


def test_search_finds_words_and_heard_words_only_in_chats_the_person_reads(c):
    a, b, out = person(c, "coordinator", "Asha Anise"), person(c), person(c)
    th = direct(c, a, b)
    m1 = say(c, th, "The Rangoli competition starts at 10 on Friday")
    m2 = say(c, th, "Another line")
    m3 = say(c, th, "100% sure_thing")
    c.execute("update chat_message set heard = 'remember the ladoo order' where id = %s", (m2,))
    got = c.execute("select * from public.chat_search('rangoli')").fetchall()
    assert [r["message_id"] for r in got] == [m1]
    assert (
        got[0]["chat"]
        and got[0]["author"] == "Asha Anise"
        and "Rangoli" in got[0]["snippet"]
        and got[0]["behind"] == 2
    )
    assert [r["message_id"] for r in c.execute("select * from public.chat_search('LADOO')")] == [m2]
    # % and _ are letters, not wildcards
    assert [r["message_id"] for r in c.execute("select * from public.chat_search('100%')")] == [m3]
    assert c.execute("select * from public.chat_search('0_s')").fetchall() == []
    refused(c, "select * from public.chat_search('a')", (), "at least 2")
    # newest first
    as_(c, b)
    say(c, th, "Rangoli colours are in the store")
    both = c.execute("select * from public.chat_search('rangoli')").fetchall()
    assert len(both) == 2 and both[0]["created_at"] > both[1]["created_at"]
    # a chat I cannot read leaks nothing, and a deleted line is not found
    as_(c, out)
    assert c.execute("select * from public.chat_search('rangoli')").fetchall() == []
    as_(c, a)
    c.execute("select public.chat_withdraw(%s)", (m1,))
    assert len(c.execute("select * from public.chat_search('rangoli')").fetchall()) == 1


def test_search_returns_at_most_fifty(c):
    a, b = person(c, "coordinator"), person(c)
    th = direct(c, a, b)
    for i in range(55):
        say(c, th, f"needle {i}")
    assert len(c.execute("select * from public.chat_search('needle')").fetchall()) == 50


def test_a_newcomer_to_a_room_does_not_find_what_was_said_before_they_joined(c):
    lead, a, late = person(c, "coordinator"), person(c), person(c)
    as_(c, lead)
    room = one(c, "select public.chat_room(null, 'Sports', %s, '{}') as id", ([a["ask_as"]],))["id"]
    say(c, room, "the secret kabaddi plan")
    one(c, "select public.chat_room(%s, null, %s, '{}') as id", (room, [late["ask_as"]]))
    c.execute(
        "update chat_member set joined_at = clock_timestamp() where thread_id = %s and staff_id = %s",
        (room, late["ask_as"]),
    )
    as_(c, late)
    assert c.execute("select * from public.chat_search('kabaddi')").fetchall() == []


def test_a_reply_to_something_said_before_the_reader_joined_a_room_shows_no_quote(c):
    lead, a, late = person(c, "coordinator"), person(c), person(c)
    as_(c, lead)
    room = one(c, "select public.chat_room(null, 'Sports', %s, '{}') as id", ([a["ask_as"]],))["id"]
    old = say(c, room, "the secret kabaddi plan")
    one(c, "select public.chat_room(%s, null, %s, '{}') as id", (room, [late["ask_as"]]))
    c.execute(
        "update chat_member set joined_at = clock_timestamp() where thread_id = %s and staff_id = %s",
        (room, late["ask_as"]),
    )
    as_(c, a)
    r = say(c, room, "see above", reply=old)
    as_(c, a)
    assert (
        line(c, room, r)["reply_body"] == "the secret kabaddi plan"
    )  # a member since before reads the quote
    as_(c, late)
    got = line(c, room, r)
    assert got["reply_body"] == "" and not got["reply_author"]  # the newcomer does not


# ------------------------------------------------------------------ mute


def test_mute_for_a_time_or_always_and_unmute(c):
    a, b, out = person(c, "coordinator"), person(c), person(c)
    th = direct(c, a, b)
    as_(c, b)
    until = one(c, "select public.chat_mute(%s, '8h') as u", (th,))["u"]
    assert dt.timedelta(hours=7) < until - dt.datetime.now(dt.UTC) < dt.timedelta(hours=9)
    assert one(c, "select muted_until from public.chats_list() where id = %s", (th,))["muted_until"] == until
    week = one(c, "select public.chat_mute(%s, '1w') as u", (th,))["u"]
    assert week - until > dt.timedelta(days=6)
    forever = one(c, "select public.chat_mute(%s, 'always') as u", (th,))["u"]
    assert forever.year > 2100
    assert one(c, "select public.chat_mute(%s, 'unmute') as u", (th,))["u"] is None
    assert one(c, "select muted_until from public.chats_list() where id = %s", (th,))["muted_until"] is None
    refused(c, "select public.chat_mute(%s, 'tomorrow')", (th,), "choose 8 hours")
    # a past mute is no mute
    c.execute(
        "update chat_member set muted_until = now() - interval '1 minute' where thread_id = %s and staff_id = %s",
        (th, b["ask_as"]),
    )
    assert one(c, "select muted_until from public.chats_list() where id = %s", (th,))["muted_until"] is None
    as_(c, out)
    refused(c, "select public.chat_mute(%s, '8h')", (th,), "not found")
    # a class chat has no member row until it is muted
    klass = rows.a_class(c, "U261 Mute")
    t = person(c, "educator", classes=["U261 Mute"])
    as_(c, t)
    ct = one(c, "select public.chat_for('class', %s) as id", (klass,))["id"]
    say(c, ct, "hello class")
    c.execute("select public.chat_mute(%s, 'always')", (ct,))
    got = one(c, "select unread, muted_until from public.chats_list() where id = %s", (ct,))
    assert got["muted_until"] is not None and got["unread"] == 0


def test_muting_makes_no_membership_so_reading_still_follows_the_grant_and_the_event(c):
    klass = rows.a_class(c, "U261 Mute2")
    t = person(c, "educator", classes=["U261 Mute2"])
    lead = person(c, "coordinator")
    as_(c, t)
    ct = one(c, "select public.chat_for('class', %s) as id", (klass,))["id"]
    c.execute("select public.chat_mute(%s, 'always')", (ct,))
    assert one(
        c, "select via_mute from chat_member where thread_id = %s and staff_id = %s", (ct, t["ask_as"])
    )["via_mute"]
    # her grant ends: the muted row does not keep the class chat open to her, and she is not among its readers
    c.execute(
        "update staff_role_grant set valid_to = (now() at time zone 'Asia/Kolkata')::date where staff_id = %s",
        (t["ask_as"],),
    )
    refused(c, "select public.chat_mute(%s, '8h')", (ct,), "not found")
    assert c.execute("select * from public.chat_messages(%s, null, 10)", (ct,)).fetchall() == []
    readers = {r["id"] for r in c.execute("select internal.chat_reader_ids(%s) as id", (ct,)).fetchall()}
    assert t["ask_as"] not in readers
    # an event chat she reads through a task: muting it, then losing the task, closes it too
    as_(c, lead)
    ev = one(
        c,
        "select public.event_make('U261 Fair', current_date + 5, %s, null, null, null) as id",
        (lead["ask_as"],),
    )["id"]
    tk = one(
        c,
        "select public.task_add('Table', %s, current_date + 2, null, %s, false, null) as id",
        (t["ask_as"], ev),
    )["id"]
    as_(c, t)
    et = one(c, "select public.chat_for('event', %s) as id", (ev,))["id"]
    c.execute("select public.chat_mute(%s, '1w')", (et,))
    as_(c, lead)
    c.execute("update task set owner_id = %s where id = %s", (lead["ask_as"], tk))
    as_(c, t)
    assert c.execute("select * from public.chat_messages(%s, null, 10)", (et,)).fetchall() == []
    refused(c, "select public.chat_mute(%s, 'unmute')", (et,), "not found")


def test_the_file_mime_rule_is_validated_not_left_unchecked():
    with db.connect() as conn:
        ok = conn.execute(
            "select convalidated from pg_constraint where conname = 'chat_file_mime_ok'"
        ).fetchone()
        assert ok and ok["convalidated"]


def test_a_muted_member_is_skipped_by_the_chat_push_unless_mentioned():
    A, B, C = "a", "b", "c"
    th = {"t": n.Thread("t", "room", "Staff room", (A, B, C), (B, C))}
    msg = n.Message("m", "t", A, dt.datetime.now(dt.UTC), mentions=(C,))
    got = n.plan_chat([msg], th, {A, B, C}, {A, B, C})
    assert [(x.staff_id, x.mentioned) for x in got] == [(C, True)]


def test_the_runner_skips_the_muted_and_still_pushes_a_mention(school):  # noqa: F811
    s = school
    c, t = s["c"], s["tenant"]
    a, b = s["entry"]["teacher"], s["entry"]["head"]
    now = dt.datetime.now(dt.UTC)
    th = c.execute(
        "insert into chat_thread (tenant_id, kind, title, made_by) values (%s, 'room', 'Staff room', %s) returning id",
        (t, a),
    ).fetchone()["id"]
    for who in (a, b):
        c.execute(
            "insert into chat_member (thread_id, staff_id, tenant_id) values (%s, %s, %s)", (th, who, t)
        )
    assert runner.run_chat(c, t, now, s["ways"], commit=False) == 0
    c.execute(
        "update chat_member set muted_until = %s where thread_id = %s and staff_id = %s",
        (now + dt.timedelta(hours=8), th, b),
    )
    c.execute(
        "insert into chat_message (tenant_id, thread_id, author_id, body, created_at) values (%s, %s, %s, 'quiet', %s)",
        (t, th, a, now + dt.timedelta(seconds=20)),
    )
    later = now + dt.timedelta(minutes=1)
    assert runner.run_chat(c, t, later, s["ways"], commit=False) == 0 and s["ways"].push.sent == []
    c.execute(
        "insert into chat_message (tenant_id, thread_id, author_id, body, mentions, created_at) values (%s, %s, %s, 'you', %s, %s)",
        (t, th, a, [b], later + dt.timedelta(seconds=30)),
    )
    assert runner.run_chat(c, t, later + dt.timedelta(minutes=1), s["ways"], commit=False) == 1
    assert s["ways"].push.sent[0][1]["title"] == "You were mentioned"
    # the mute over: the next message is pushed again
    c.execute(
        "update chat_member set muted_until = %s where thread_id = %s and staff_id = %s",
        (now - dt.timedelta(hours=1), th, b),
    )
    c.execute(
        "insert into chat_message (tenant_id, thread_id, author_id, body, created_at) values (%s, %s, %s, 'loud', %s)",
        (t, th, a, later + dt.timedelta(minutes=1, seconds=30)),
    )
    assert runner.run_chat(c, t, later + dt.timedelta(minutes=2), s["ways"], commit=False) == 1


# ------------------------------------------------------------------ voice notes


def voice(c, th, secs=12, name="voice.webm", mime="audio/webm", body=WEBM):
    return one(c, "select public.chat_file_add(%s, %s, %s, %s, %s) as id", (th, name, mime, body, secs))["id"]


def test_a_voice_note_keeps_its_length_and_its_words_once_for_its_writer(c):
    a, b, out = person(c, "coordinator"), person(c), person(c)
    th = direct(c, a, b)
    f = voice(c, th, 47)
    m = one(c, "select public.chat_send(%s, '', %s, '{}', 'v1') as id", (th, Jsonb([{"file_id": str(f)}])))[
        "id"
    ]
    got = line(c, th, m)
    assert got["files"] == [
        {"file_id": str(f), "name": "voice.webm", "mime": "audio/webm", "size": len(WEBM), "secs": 47}
    ]
    assert (
        one(c, "select last_line from public.chats_list() where id = %s", (th,))["last_line"] == "Voice note"
    )
    assert one(c, "select name, mime, body from public.chat_voice(%s)", (m,))["mime"] == "audio/webm"
    c.execute("select public.chat_heard(%s, '  Please order the ladoo  ')", (m,))
    assert line(c, th, m)["heard"] == "Please order the ladoo"
    c.execute("select public.chat_heard(%s, 'something else')", (m,))  # once
    assert line(c, th, m)["heard"] == "Please order the ladoo"
    assert c.execute("select * from public.chat_voice(%s)", (m,)).fetchall() == []
    assert [r["message_id"] for r in c.execute("select * from public.chat_search('ladoo')")] == [m]
    as_(c, b)
    assert line(c, th, m)["heard"] == "Please order the ladoo"
    assert c.execute("select * from public.chat_voice(%s)", (m,)).fetchall() == []
    refused(c, "select public.chat_heard(%s, 'mine')", (m,), "only the writer")
    as_(c, out)
    refused(c, "select public.chat_heard(%s, 'mine')", (m,), "not found")
    # a deleted note's file and words are gone
    as_(c, a)
    c.execute("select public.chat_withdraw(%s)", (m,))
    assert c.execute("select * from public.chat_file(%s)", (f,)).fetchall() == []
    assert line(c, th, m)["heard"] is None


def test_a_voice_note_needs_a_length_up_to_five_minutes_and_a_text_message_gets_no_words(c):
    a, b = person(c, "coordinator"), person(c)
    th = direct(c, a, b)
    refused(c, "select public.chat_file_add(%s, 'v.webm', 'audio/webm', %s)", (th, WEBM), "5 minutes")
    refused(c, "select public.chat_file_add(%s, 'v.webm', 'audio/webm', %s, 301)", (th, WEBM), "5 minutes")
    assert voice(c, th, 300) is not None
    refused(
        c,
        "select public.chat_file_add(%s, 'v.webm', 'audio/webm', %s, 5)",
        (th, b"0" * (4 * 1024 * 1024 + 1)),
        "over 4 MB",
    )
    m = say(c, th, "just words")
    c.execute("select public.chat_heard(%s, 'invented')", (m,))
    assert line(c, th, m)["heard"] is None


# ------------------------------------------------------------------ the engine route


@pytest.fixture
def client(monkeypatch):
    from fastapi.testclient import TestClient

    from engine.api.app import app

    monkeypatch.setenv("ENGINE_KEY", "test-engine-key")
    with TestClient(app) as cl:
        yield cl


KEY = {"X-Engine-Key": "test-engine-key"}


def test_the_hear_route_gives_words_or_none_without_a_key(client, monkeypatch):
    body = {"audio_b64": base64.b64encode(WEBM).decode(), "filename": "voice.webm"}
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    assert client.post("/work/chat/hear", json=body, headers=KEY).json() == {"heard": ""}
    monkeypatch.setenv("SARVAM_API_KEY", "stub")
    seen = {}

    def fake(audio, filename, terms, client=None, key=None):
        seen.update(audio=audio, filename=filename, terms=terms)
        return speech.Heard("  order the ladoo ", "en-IN", "r")

    monkeypatch.setattr(speech, "transcribe", fake)
    assert client.post("/work/chat/hear", json=body, headers=KEY).json() == {"heard": "order the ladoo"}
    assert seen == {"audio": WEBM, "filename": "voice.webm", "terms": []}

    def broken(*a, **k):
        raise speech.SpeechError("speech to text did not answer (ConnectError)")

    monkeypatch.setattr(speech, "transcribe", broken)
    got = client.post("/work/chat/hear", json=body, headers=KEY)
    assert got.status_code == 424 and "did not answer" in got.json()["detail"]
    assert client.post("/work/chat/hear", json={**body, "audio_b64": "!!"}, headers=KEY).status_code == 422
    assert client.post("/work/chat/hear", json=body).status_code in (401, 403)
