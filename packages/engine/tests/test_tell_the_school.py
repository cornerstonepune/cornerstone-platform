"""Tell the school (ADR 0273, supabase/migrations/20270525090000_parent_tell_school.sql): the parent's pick of a ticket type
tags, levels and routes the form's ticket; a voice note or photo travels with it; the staff who see the ticket read it,
open its files and answer it, and nobody else does. Rows are made up and rolled back."""

import base64
import os

import psycopg.errors
import pytest
from psycopg.types.json import Jsonb

from engine.core import db
from tests import ticket_rows as tr

pytestmark = [
    pytest.mark.core,
    pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)"),
]

VOICE = {
    "kind": "voice",
    "name": "voice-note.webm",
    "mime": "audio/webm",
    "data": base64.b64encode(b"OggS-made-up").decode(),
}
PHOTO = {
    "kind": "photo",
    "name": "knee.jpg",
    "mime": "image/jpeg",
    "data": base64.b64encode(b"\xff\xd8made-up").decode(),
}


@pytest.fixture
def school():
    with db.connect() as c:
        yield tr.a_ticket_school(c)
        c.rollback()


def tell(s, parent, child, type_code, body, files=(), dates=(None, None)):
    """Files through the parent's door, as the website does (role app_web) → the request's id."""
    return tr.as_staff(
        s,
        "office",
        "select pii.file_parent_request_typed(%s, %s, %s, %s, %s, %s, %s::jsonb) as id",
        (parent, child, type_code, body, *dates, Jsonb(list(files))),
    )[0]["id"]


def ticket_of(s, req):
    return s["c"].execute("select * from ticket where request_id = %s", (req,)).fetchone()


def test_the_parents_pick_types_levels_and_routes_the_ticket(school):
    s, c = school, school["c"]
    hurt = tell(s, s["a"]["parent"], s["a"]["child"], "injury", "She fell in the play area")
    t = ticket_of(s, hurt)
    assert (t["source"], t["type_code"], t["level"], t["class_label"]) == ("form", "injury", 4, "class-k2-f")
    req = c.execute("select kind, type_code from pii.parent_request where id = %s", (hurt,)).fetchone()
    assert (req["kind"], req["type_code"]) == ("concern", "injury")
    fees = tell(s, s["a"]["parent"], None, "fees", "Paid the second instalment")
    assert (ticket_of(s, fees)["type_code"], ticket_of(s, fees)["level"]) == ("fees", 2)
    # fees are not the class's (ADR 0263 class_sees): its educator does not see that ticket, the coordinator does
    mine = {r["id"] for r in tr.as_staff(s, "teacher", "select id from public.my_tickets()")}
    assert ticket_of(s, hurt)["id"] in mine and ticket_of(s, fees)["id"] not in mine
    assert tr.as_staff(s, "teacher", "select * from pii.ticket_form(%s)", (ticket_of(s, fees)["id"],)) == []
    absent = tell(
        s, s["a"]["parent"], s["a"]["child"], "absence", "Wedding", dates=("2027-03-04", "2027-03-05")
    )
    a = c.execute(
        "select kind, absent_from::text, absent_to::text from pii.parent_request where id = %s", (absent,)
    ).fetchone()
    assert (a["kind"], a["absent_from"], a["absent_to"]) == ("absence", "2027-03-04", "2027-03-05")
    assert ticket_of(s, absent)["type_code"] == "absence"


def test_a_voice_note_alone_is_enough_and_its_bytes_are_kept(school):
    s, c = school, school["c"]
    req = tell(s, s["a"]["parent"], s["a"]["child"], "upset", "  ", files=[VOICE, PHOTO])
    assert (
        c.execute("select body from pii.parent_request where id = %s", (req,)).fetchone()["body"]
        == "(a voice note)"
    )
    kept = c.execute(
        "select kind, name, mime, body from pii.parent_request_file where request_id = %s order by created_at, id",
        (req,),
    ).fetchall()
    assert sorted((f["kind"], f["mime"], bytes(f["body"])) for f in kept) == [
        ("photo", "image/jpeg", b"\xff\xd8made-up"),
        ("voice", "audio/webm", b"OggS-made-up"),
    ]
    with pytest.raises(psycopg.errors.RaiseException):
        c.execute("update pii.parent_request_file set name = 'x' where request_id = %s", (req,))


@pytest.mark.parametrize(
    ("type_code", "body", "files", "code"),
    [
        ("absence-ish", "Words", [], "23514"),  # not a type of this school
        ("admissions", "Words", [], "23514"),  # not a parent's: the form does not offer it
        ("concern", "Words", [], "23514"),  # old forms only
        ("health", "", [], "23514"),  # no words and no file
        ("health", "Words", [VOICE] * 5, "23514"),  # more than four files
        ("health", "Words", [{**PHOTO, "mime": "text/html"}], "23514"),  # a kind the school cannot open
    ],
)
def test_the_parents_door_refuses(school, type_code, body, files, code):
    s = school
    with pytest.raises(psycopg.Error) as e:
        tell(s, s["a"]["parent"], s["a"]["child"], type_code, body, files=files)
    assert e.value.sqlstate == code


def test_another_familys_child_is_refused(school):
    s = school
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        tell(s, s["a"]["parent"], s["b"]["child"], "health", "Not mine")


def test_the_class_reads_plays_and_answers_its_form_and_another_class_does_not(school):
    s, c = school, school["c"]
    req = tell(s, s["a"]["parent"], s["a"]["child"], "health", "Cough syrup in the bag", files=[VOICE])
    tk = ticket_of(s, req)["id"]
    said = tr.as_staff(s, "teacher", "select * from pii.ticket_form(%s)", (tk,))
    assert len(said) == 1 and said[0]["body"] == "Cough syrup in the bag"
    assert said[0]["child_name"].startswith("A") and said[0]["grade_code"] == "K2"
    (f,) = said[0]["files"]
    assert (f["kind"], f["name"], f["size"]) == ("voice", "voice-note.webm", len(b"OggS-made-up"))
    got = tr.as_staff(s, "teacher", "select * from pii.ticket_form_file(%s, %s)", (tk, f["id"]))
    assert bytes(got[0]["body"]) == b"OggS-made-up"
    # the other class's educator sees nothing, and cannot answer
    assert tr.as_staff(s, "teacher2", "select * from pii.ticket_form(%s)", (tk,)) == []
    assert tr.as_staff(s, "teacher2", "select * from pii.ticket_form_file(%s, %s)", (tk, f["id"])) == []
    no = tr.as_staff(s, "teacher2", "select pii.ticket_form_answer(%s, 'Noted', 'Someone') as ok", (tk,))
    assert no[0]["ok"] is False
    ok = tr.as_staff(
        s,
        "teacher",
        "select pii.ticket_form_answer(%s, 'Noted, given after lunch', 'Asha (K2 F educator)') as ok",
        (tk,),
    )
    assert ok[0]["ok"] is True
    t = c.execute("select state, replied_at from ticket where id = %s", (tk,)).fetchone()
    assert t["state"] == "resolved" and t["replied_at"] is not None
    a = c.execute("select answer, answered_by from pii.parent_request where id = %s", (req,)).fetchone()
    assert (a["answer"], a["answered_by"]) == ("Noted, given after lunch", "Asha (K2 F educator)")
    again = tr.as_staff(s, "teacher", "select pii.ticket_form_answer(%s, 'Again', 'Asha') as ok", (tk,))
    assert again[0]["ok"] is False
    logged = c.execute(
        "select count(*) as n from access_log where child_id = %s and action = 'read_ticket_form'",
        (s["a"]["child"],),
    ).fetchone()["n"]
    assert logged >= 1


def test_the_website_cannot_read_the_files_table(school):
    s = school
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        tr.as_staff(s, "office", "select count(*) from pii.parent_request_file")


def test_a_grievance_stays_its_readers_only_though_the_class_sees_its_ticket(school):
    s = school
    req = tell(s, s["a"]["parent"], s["a"]["child"], "grievance", "About the class educator", files=[PHOTO])
    tk = ticket_of(s, req)["id"]
    fid = (
        s["c"]
        .execute("select id from pii.parent_request_file where request_id = %s", (req,))
        .fetchone()["id"]
    )
    assert tr.as_staff(s, "teacher", "select * from pii.ticket_form(%s)", (tk,)) == []
    assert tr.as_staff(s, "teacher", "select * from pii.ticket_form_file(%s, %s)", (tk, fid)) == []
    no = tr.as_staff(s, "teacher", "select pii.ticket_form_answer(%s, 'Noted', 'Asha') as ok", (tk,))
    assert no[0]["ok"] is False
    said = tr.as_staff(
        s, "office", "select body from pii.ticket_form(%s)", (tk,)
    )  # the coordinator reads grievances
    assert [r["body"] for r in said] == ["About the class educator"]
    assert len(tr.as_staff(s, "office", "select * from pii.ticket_form_file(%s, %s)", (tk, fid))) == 1
