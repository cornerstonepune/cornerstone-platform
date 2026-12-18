"""Files in staff chat (supabase/migrations/20270510090100_work_files.sql, ADR 0260): a file added and sent shows in the message,
someone who cannot read the thread cannot read the file, over 4 MB is refused, and a file of another thread (or another person's, or
one already sent) cannot be attached. Rows are made up and rolled back."""

import os
import uuid

import psycopg.errors
import pytest
from psycopg.types.json import Jsonb

from engine.core import db
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082"
)
REFUSED = psycopg.errors.RaiseException


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


def person(c, role, name="Placeholder Person"):
    return rows.a_person(c, f"files-{role}-{uuid.uuid4().hex[:6]}@cornerstone.test", name=name, role=role)


def one(c, query, args=()):
    return c.execute(query, args).fetchone()


def refused(c, query, args, words):
    c.execute("savepoint s")
    with pytest.raises(REFUSED, match=words):
        c.execute(query, args)
    c.execute("rollback to savepoint s")


def add(c, thread, name="board.png", mime="image/png", body=PNG):
    return one(c, "select public.chat_file_add(%s, %s, %s, %s) as id", (thread, name, mime, body))["id"]


def send(c, thread, files, key, body="Here it is"):
    return one(c, "select public.chat_send(%s, %s, %s, '{}', %s) as id", (thread, body, Jsonb(files), key))[
        "id"
    ]


def test_a_file_added_and_sent_shows_in_the_message_and_opens_for_the_readers(c):
    coordinator, educator = person(c, "coordinator"), person(c, "educator")
    c.execute("update config set value = '{\"roles\": \"all\"}' where key = 'work.on'")
    rows.asking_as(c, coordinator)
    th = one(c, "select public.chat_direct(%s) as id", (educator["ask_as"],))["id"]
    f = add(c, th)
    # not yet sent: only its maker opens it
    assert one(c, "select name, mime, body from public.chat_file(%s)", (f,))["body"] == PNG
    rows.asking_as(c, educator)
    assert c.execute("select * from public.chat_file(%s)", (f,)).fetchall() == []
    rows.asking_as(c, coordinator)
    m = send(c, th, [{"file_id": str(f)}], "k1")
    msg = [r for r in c.execute("select * from public.chat_messages(%s, null, 50)", (th,)) if r["id"] == m][0]
    assert msg["files"] == [{"file_id": str(f), "name": "board.png", "mime": "image/png", "size": len(PNG)}]
    # the same press again is the same message, and the file is not sent twice
    assert send(c, th, [{"file_id": str(f)}], "k1") == m
    # a file alone, with no words, is a message
    g = add(c, th, "plan.pdf", "application/pdf", b"%PDF-1.4\n%%EOF\n")
    assert send(c, th, [{"file_id": str(g)}], "k2", body="") is not None
    # the other person in the chat opens the sent file
    rows.asking_as(c, educator)
    got = one(c, "select name, mime, body from public.chat_file(%s)", (f,))
    assert (got["name"], got["mime"], bytes(got["body"])) == ("board.png", "image/png", PNG)


def test_someone_who_cannot_read_the_thread_cannot_read_or_add_a_file(c):
    coordinator, educator, other = person(c, "coordinator"), person(c, "educator"), person(c, "educator")
    c.execute("update config set value = '{\"roles\": \"all\"}' where key = 'work.on'")
    rows.asking_as(c, coordinator)
    th = one(c, "select public.chat_direct(%s) as id", (educator["ask_as"],))["id"]
    f = add(c, th)
    send(c, th, [{"file_id": str(f)}], "k1")
    rows.asking_as(c, other)
    assert c.execute("select * from public.chat_file(%s)", (f,)).fetchall() == []
    refused(c, "select public.chat_file_add(%s, 'x.png', 'image/png', %s)", (th, PNG), "not found")


def test_a_file_over_4_mb_or_of_a_wrong_kind_is_refused(c):
    coordinator, educator = person(c, "coordinator"), person(c, "educator")
    rows.asking_as(c, coordinator)
    th = one(c, "select public.chat_direct(%s) as id", (educator["ask_as"],))["id"]
    refused(
        c,
        "select public.chat_file_add(%s, 'big.pdf', 'application/pdf', %s)",
        (th, b"0" * (4 * 1024 * 1024 + 1)),
        "over 4 MB",
    )
    refused(
        c,
        "select public.chat_file_add(%s, 'run.exe', 'application/x-msdownload', %s)",
        (th, b"MZ"),
        "choose a picture",
    )
    assert add(c, th, "a.heic", "image/heic", b"heic") is not None
    assert add(c, th, "edge.pdf", "application/pdf", b"0" * (4 * 1024 * 1024)) is not None


def test_a_file_of_another_thread_or_person_or_already_sent_cannot_be_attached(c):
    coordinator, educator, third = person(c, "coordinator"), person(c, "educator"), person(c, "educator")
    c.execute("update config set value = '{\"roles\": \"all\"}' where key = 'work.on'")
    rows.asking_as(c, coordinator)
    one_th = one(c, "select public.chat_direct(%s) as id", (educator["ask_as"],))["id"]
    two_th = one(c, "select public.chat_direct(%s) as id", (third["ask_as"],))["id"]
    f = add(c, one_th)
    refused(
        c,
        "select public.chat_send(%s, 'x', %s, '{}', 'a')",
        (two_th, Jsonb([{"file_id": str(f)}])),
        "not one of yours",
    )
    refused(
        c,
        "select public.chat_send(%s, 'x', %s, '{}', 'b')",
        (one_th, Jsonb([{"file_id": str(uuid.uuid4())}])),
        "not one of yours",
    )
    refused(
        c,
        "select public.chat_send(%s, 'x', %s, '{}', 'c')",
        (one_th, Jsonb([{"path": "tenant/x"}])),
        "not one of yours",
    )
    # a file made by someone else in the same chat
    rows.asking_as(c, educator)
    theirs = add(c, one_th)
    rows.asking_as(c, coordinator)
    refused(
        c,
        "select public.chat_send(%s, 'x', %s, '{}', 'd')",
        (one_th, Jsonb([{"file_id": str(theirs)}])),
        "not one of yours",
    )
    # a file already sent
    send(c, one_th, [{"file_id": str(f)}], "e")
    refused(
        c,
        "select public.chat_send(%s, 'again', %s, '{}', 'f')",
        (one_th, Jsonb([{"file_id": str(f)}])),
        "already sent",
    )


def test_the_site_writes_chat_files_only_through_the_doors(c):
    coordinator = person(c, "coordinator")
    rows.asking_as(c, coordinator)
    c.execute("savepoint s")
    c.execute("set local role app_web")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        c.execute("delete from chat_file")
    c.execute("rollback to savepoint s")
