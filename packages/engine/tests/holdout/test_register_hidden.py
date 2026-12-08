"""The morning register (SO-register, ADR 0166): the rules the database holds, so the educator's phone, the office's
page and the engine read and write it one way. Hidden: children's data, privacy and the database's own refusals. Every
person is made up; rolled back."""

import json
import os
from datetime import timedelta

import psycopg
import pytest

from engine.core import db
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _class(c, s, label="K2-A", grade="K2", section="A"):
    return c.execute(
        "insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section, label)"
        " values (%s, %s, %s, %s, %s, %s) returning id",
        (s["tenant"], s["gurukul"], s["year"], grade, section, label),
    ).fetchone()["id"]


def _enrol(c, s, kid, klass, start, end=None, roll="1"):
    c.execute(
        "insert into enrolment (tenant_id, child_id, class_id, roll_no, from_date, to_date, recorded_by)"
        " values (%s, %s, %s, %s, %s, %s, 'a test')",
        (s["tenant"], kid, klass, roll, start, end),
    )


def _save(c, klass, on, marks, office=False, actor="Bina Basil"):
    body = json.dumps([{"child_id": str(k), "mark": m} for k, m in marks])
    return c.execute(
        "select register_save(%s, %s, %s::jsonb, %s, %s) as n", (klass, on, body, actor, office)
    ).fetchone()["n"]


def _day(c, s, on, classes=None):
    rows = c.execute(
        "select * from pii.register_day(%s, %s, %s, 'a test')", (s["tenant"], on, classes)
    ).fetchall()
    return {r["child_id"]: r for r in rows}


def _absence(c, s, kid, start, end, words="fever"):
    parent = c.execute(
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
        (s["tenant"], s["family"]),
    ).fetchone()["id"]
    c.execute(
        "insert into pii.parent_request (tenant_id, family_id, parent_id, child_id, kind, body, absent_from, absent_to,"
        " channel) values (%s, %s, %s, %s, 'absence', %s, %s, %s, 'page')",
        (s["tenant"], s["family"], parent, kid, words, start, end),
    )


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["family"] = fee_rows.a_family(c, s)
        s["today"] = c.execute("select internal.school_day(%s, now()) as d", (s["tenant"],)).fetchone()["d"]
        s["k2"] = _class(c, s)
        s["kids"] = []
        for i in range(3):
            kid = fee_rows.a_child(c, s, s["family"], "K2")
            _enrol(c, s, kid, s["k2"], s["today"] - timedelta(days=60), roll=str(i + 1))
            s["kids"].append(kid)
        yield c, s
        c.rollback()


def test_a_class_with_no_mark_has_not_taken_its_register(school):
    c, s = school
    day = _day(c, s, s["today"], [s["k2"]])
    assert set(day) == set(s["kids"])
    assert all(r["mark"] is None for r in day.values())


def test_a_saved_register_reads_back_with_who_marked(school):
    c, s = school
    a, b, d = s["kids"]
    assert _save(c, s["k2"], s["today"], [(a, "here"), (b, "away"), (d, "late")]) == 3
    day = _day(c, s, s["today"], [s["k2"]])
    assert [day[k]["mark"] for k in (a, b, d)] == ["here", "away", "late"]
    assert day[a]["marked_by"] == "Bina Basil"


def test_a_parents_absence_covering_the_day_reads_as_told_and_one_that_does_not_does_not(school):
    c, s = school
    a, b, d = s["kids"]
    _absence(c, s, a, s["today"] - timedelta(days=1), s["today"] + timedelta(days=1), "fever, back Thursday")
    _absence(c, s, b, s["today"] - timedelta(days=5), s["today"] - timedelta(days=2), "old trip")
    _save(c, s["k2"], s["today"], [(a, "away"), (b, "away"), (d, "here")])
    day = _day(c, s, s["today"], [s["k2"]])
    assert (day[a]["told"], day[a]["told_words"]) == (True, "fever, back Thursday")
    assert (day[b]["told"], day[b]["told_words"]) == (False, None)  # away, not told
    logged = c.execute(
        "select count(*) as n from access_log where tenant_id = %s and action = 'read_absence_notice'",
        (s["tenant"],),
    ).fetchone()["n"]
    assert logged == 1


def test_a_notice_sent_after_the_register_still_turns_not_told_into_told(school):
    c, s = school
    a = s["kids"][0]
    _save(c, s["k2"], s["today"], [(a, "away")])
    assert _day(c, s, s["today"], [s["k2"]])[a]["told"] is False
    _absence(c, s, a, s["today"], s["today"])
    assert _day(c, s, s["today"], [s["k2"]])[a]["told"] is True


def test_a_change_is_a_new_mark_and_the_newest_wins_never_an_edit(school):
    c, s = school
    a = s["kids"][0]
    _save(c, s["k2"], s["today"], [(a, "here")])
    _save(c, s["k2"], s["today"], [(a, "late")], actor="Asha Almond")
    day = _day(c, s, s["today"], [s["k2"]])
    assert (day[a]["mark"], day[a]["marked_by"]) == ("late", "Asha Almond")
    n = c.execute("select count(*) as n from register_mark where child_id = %s", (a,)).fetchone()["n"]
    assert n == 2
    for sql in ("update register_mark set mark = 'here'", "delete from register_mark"):
        with pytest.raises(psycopg.Error):
            with c.transaction():
                c.execute(sql + " where child_id = %s", (a,))


def test_only_children_of_the_class_that_day_and_never_a_future_day(school):
    c, s = school
    other_class = _class(c, s, "K1-A", "K1")
    stranger = fee_rows.a_child(c, s, s["family"], "K1")
    _enrol(c, s, stranger, other_class, s["today"] - timedelta(days=60))
    left = fee_rows.a_child(c, s, s["family"], "K2")
    _enrol(c, s, left, s["k2"], s["today"] - timedelta(days=60), s["today"] - timedelta(days=1), roll="9")
    for kid in (stranger, left):
        with pytest.raises(psycopg.Error):
            with c.transaction():
                _save(c, s["k2"], s["today"], [(kid, "here")])
    assert left not in _day(c, s, s["today"], [s["k2"]])
    with pytest.raises(psycopg.Error):
        with c.transaction():
            _save(c, s["k2"], s["today"] + timedelta(days=1), [(s["kids"][0], "here")])


def test_an_educator_changes_only_today_the_office_any_past_day(school):
    c, s = school
    a = s["kids"][0]
    yesterday = s["today"] - timedelta(days=1)
    with pytest.raises(psycopg.Error):
        with c.transaction():
            _save(c, s["k2"], yesterday, [(a, "here")])
    assert _save(c, s["k2"], yesterday, [(a, "away")], office=True, actor="the office") == 1


def test_the_attendance_report_is_not_touched(school):
    c, s = school
    before = c.execute(
        "select count(*) as n from attendance where tenant_id = %s", (s["tenant"],)
    ).fetchone()["n"]
    _save(c, s["k2"], s["today"], [(k, "away") for k in s["kids"]])
    after = c.execute("select count(*) as n from attendance where tenant_id = %s", (s["tenant"],)).fetchone()[
        "n"
    ]
    assert before == after == 0


def test_every_class_when_none_is_named_and_only_this_school(school):
    c, s = school
    other_class = _class(c, s, "G1-A", "G1")
    kid = fee_rows.a_child(c, s, s["family"], "G1")
    _enrol(c, s, kid, other_class, s["today"] - timedelta(days=60))
    day = _day(c, s, s["today"])
    assert set(day) == set(s["kids"]) | {kid}
    assert {r["class_id"] for r in day.values()} == {s["k2"], other_class}
