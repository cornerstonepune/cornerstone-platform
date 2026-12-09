"""A parent's Timetable and Progress doors (ADR 0192), read the way the website reads them (role app_web): the child's
class's week and the child's marked days come to the child's own parent, and another family's parent gets no rows from
any of the three doors, for a child that is not theirs. All rows are made up and rolled back."""

import os

import pytest

from engine.core import db
from tests import parent_desk_rows as desk

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

WEEK = "select * from pii.parent_week(%s, %s, current_date)"
DAYS = "select * from pii.parent_days(%s, %s, current_date - 40, current_date)"
NOTES = "select * from pii.parent_notes(%s, %s)"


@pytest.fixture
def school():
    with db.connect() as c:
        s = desk.a_desk_school(c)
        t, child = s["tenant"], s["a"]["child"]
        c.execute(
            "insert into config (tenant_id, key, value) values (%s, 'educator.timetable_enabled', 'true'::jsonb)"
            " on conflict (tenant_id, key) do update set value = excluded.value",
            (t,),
        )
        klass = c.execute(
            "select class_id as id, tenant_id from enrolment where child_id = %s", (child,)
        ).fetchone()
        campus = c.execute("select campus_id from school_class where id = %s", (klass["id"],)).fetchone()[
            "campus_id"
        ]
        monday = c.execute("select date_trunc('week', current_date)::date as d").fetchone()["d"]
        day = c.execute(
            "insert into school_day (tenant_id, campus_id, on_date, kind) values (%s, %s, %s, 'teaching') returning id",
            (t, campus, monday),
        ).fetchone()["id"]
        for starts, label, fixed, subject, kind in (
            ("09:00", "Circle time", True, None, "fixed"),
            ("09:30", "Maths period", False, "math", "subject"),
        ):
            per = c.execute(
                "insert into period (tenant_id, grade_code, ord, starts_at, ends_at, label, fixed)"
                " values (%s, 'K2', 90, %s, %s::time + interval '30 minutes', %s, %s) returning id",
                (t, starts, starts, label, fixed),
            ).fetchone()["id"]
            c.execute(
                "insert into session (tenant_id, school_class_id, school_day_id, period_id, subject_code, kind)"
                " values (%s, %s, %s, %s, %s, %s)",
                (t, klass["id"], day, per, subject, kind),
            )
        s["monday"], s["class"] = monday, klass["id"]
        yield s
        c.rollback()


def test_the_childs_own_parent_sees_the_week(school):
    a = school["a"]
    rows = desk.as_web(school, None, WEEK, (a["parent"], a["child"]))
    assert [(r["label"], r["kind"], r["weekday"]) for r in rows] == [
        ("Circle time", "fixed", 1),
        ("Maths", "subject", 1),
    ]


def test_a_child_who_joins_mid_week_has_the_days_from_the_join(school):
    c, a = school["c"], school["a"]
    t, klass = school["tenant"], school["class"]
    c.execute(
        "set local session_replication_role = replica"
    )  # move the enrolment, not the school's rules about it
    c.execute(
        "update enrolment set from_date = %s::date + 2 where child_id = %s and class_id = %s",
        (school["monday"], a["child"], klass),
    )
    assert (
        desk.as_web(school, None, WEEK, (a["parent"], a["child"])) == []
    )  # joined Wednesday: Monday's lessons are not theirs
    day = c.execute(
        "select id, campus_id from school_day where tenant_id = %s and on_date = %s::date + 2 and campus_id = (select campus_id from school_class where id = %s)",
        (t, school["monday"], klass),
    ).fetchone()
    if day is None:
        day = c.execute(
            "insert into school_day (tenant_id, campus_id, on_date, kind) select %s, campus_id, %s::date + 2, 'teaching' from school_class where id = %s returning id",
            (t, school["monday"], klass),
        ).fetchone()
    per = c.execute("select id from period where tenant_id = %s and label = 'Maths period'", (t,)).fetchone()[
        "id"
    ]
    c.execute(
        "insert into session (tenant_id, school_class_id, school_day_id, period_id, subject_code, kind) values (%s, %s, %s, %s, 'math', 'subject')",
        (t, klass, day["id"], per),
    )
    rows = desk.as_web(school, None, WEEK, (a["parent"], a["child"]))
    assert [(r["label"], r["weekday"]) for r in rows] == [("Maths", 3)]


def test_the_week_is_empty_while_the_school_has_not_switched_it_on(school):
    a = school["a"]
    school["c"].execute(
        "update config set value = 'false'::jsonb where key = 'educator.timetable_enabled' and tenant_id = %s",
        (school["tenant"],),
    )
    assert desk.as_web(school, None, WEEK, (a["parent"], a["child"])) == []


def test_another_familys_parent_gets_no_week_for_a_child_that_is_not_theirs(school):
    a, b = school["a"], school["b"]
    assert desk.as_web(school, None, WEEK, (b["parent"], a["child"])) == []
    assert desk.as_web(school, None, WEEK, (a["parent"], b["child"])) == []


def test_a_days_mark_is_the_newest_register_mark_else_the_attendance_report(school):
    c, a = school["c"], school["a"]
    t, child, klass = school["tenant"], a["child"], school["class"]
    c.execute(
        "insert into config (tenant_id, key, value) values (%s, 'attendance.program_grades', '{\"K2\": \"K2\"}'::jsonb),"
        " (%s, 'attendance.start_times', '{\"K2\": \"09:00\"}'::jsonb) on conflict (tenant_id, key) do update set value = excluded.value",
        (t, t),
    )
    for n, mark in ((2, "here"), (2, "away"), (3, "late")):  # day -2: here, then away: the newest, away
        c.execute(
            "insert into register_mark (tenant_id, child_id, class_id, on_date, mark, marked_by)"
            " values (%s, %s, %s, current_date - %s, %s, 'a test')",
            (t, child, klass, n, mark),
        )
    for n, program, status, at in (
        (4, "K2", "present", "08:50"),
        (5, "K2", "present", "09:20"),
        (6, "K2", "absent", None),
        (7, "Daycare", "present", "08:00"),
        (3, "K2", "absent", None),
    ):
        c.execute(
            "insert into attendance (tenant_id, child_id, on_date, program, status, in_time)"
            " values (%s, %s, current_date - %s, %s, %s, %s)",
            (t, child, n, program, status, at),
        )
    c.execute(
        "select pii.file_parent_request(%s, %s, 'absence', 'ill', current_date - 2, current_date - 2, 'page')",
        (a["parent"], child),
    )
    rows = desk.as_web(school, None, DAYS, (a["parent"], child))
    got = {
        (r["on_date"] - c.execute("select current_date as d").fetchone()["d"]).days: (r["mark"], r["told"])
        for r in rows
    }
    assert got == {
        -2: ("away", True),
        -3: ("late", False),
        -4: ("here", False),
        -5: ("late", False),
        -6: ("away", False),
    }


def test_another_familys_parent_gets_no_days_and_no_notes_for_a_child_that_is_not_theirs(school):
    c, a, b = school["c"], school["a"], school["b"]
    c.execute(
        "insert into register_mark (tenant_id, child_id, class_id, on_date, mark, marked_by)"
        " values (%s, %s, %s, current_date, 'here', 'a test')",
        (school["tenant"], a["child"], school["class"]),
    )
    assert len(desk.as_web(school, None, DAYS, (a["parent"], a["child"]))) == 1
    assert desk.as_web(school, None, DAYS, (b["parent"], a["child"])) == []
    assert desk.as_web(school, None, NOTES, (b["parent"], a["child"])) == []


def test_only_a_sent_note_reaches_its_childs_parent(school):
    c, a, b = school["c"], school["a"], school["b"]
    lines = (  # two lines whose words are not in alphabetical order: they come back as the educator wrote them
        '[{"id": "l1", "words": "Reads with expression", "evidence": []},'
        ' {"id": "l2", "words": "Adds without exchange", "evidence": []}]'
    )
    c.execute(
        "set local session_replication_role = replica"
    )  # the approvals a real send needs are not what this test is about
    for sent in ("now()", "null"):
        c.execute(
            f"insert into parent_note (tenant_id, child_id, week, body, lines, sent_at) values (%s, %s, current_date, 'x', %s::jsonb, {sent})",
            (school["tenant"], a["child"], lines),
        )
    c.execute("set local session_replication_role = origin")
    rows = desk.as_web(school, None, NOTES, (a["parent"], a["child"]))
    assert [r["words"] for r in rows] == [["Reads with expression", "Adds without exchange"]]
    assert desk.as_web(school, None, NOTES, (b["parent"], a["child"])) == []
