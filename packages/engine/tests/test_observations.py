"""What adults see a child do, in the database (supabase/migrations/20270426090000_observations.sql, ADR 0240): a note is
written only about a child the writer may see, tagged to one of the school's areas, never changed (a correction or a
withdrawal replaces it), a pattern only from repeats, red notes' words kept to those who mind the class, and the website
writing the table only through the doors. Rows are made up and rolled back."""

import os
import uuid

import psycopg.errors
import pytest

from engine.core import db
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


def person(c, role):
    who = rows.a_person(c, f"obs-{role}-{uuid.uuid4().hex[:6]}@cornerstone.test", role=role)
    if role != "educator":  # a school-wide role reaches every child through its open grant
        c.execute(
            "insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)"
            " select tenant_id, id, %s, current_date - 30, 'tests' from staff where id = %s"
            " and not exists (select 1 from staff_role_grant g where g.staff_id = %s and g.role_code = %s)",
            (role, who["ask_as"], who["ask_as"], role),
        )
    return who


def child(c):
    return rows.a_child_in(c, f"OB-{uuid.uuid4().hex[:4]}", roll="1")


def class_of(c, kid):
    return c.execute("select class_id from enrolment where child_id = %s", (kid,)).fetchone()["class_id"]


def class_teacher(c, who, cls):
    c.execute(
        "insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, valid_from, granted_by)"
        " select tenant_id, id, 'class_teacher', %s, current_date - 30, 'tests' from staff where id = %s",
        (cls, who["ask_as"]),
    )


def add(
    c,
    kid,
    area="self_control",
    theme="pushes_in",
    signal="amber",
    words="Pushed in the lunch line",
    days_ago=0,
):
    return c.execute(
        AT_SCHOOL_DAY,
        (kid, area, theme, signal, words, days_ago),
    ).fetchone()["id"]


# A note `d` days before the school's today, not the server's: between 18:30 and 00:00 UTC Pune is a day ahead, and a
# note dated the server's tomorrow is the school's today (nightly 19 Dec, 23:50 UTC: "after today" not refused).
AT_SCHOOL_DAY = (
    "with a (k, ar, th, si, w, d) as (values (%s::uuid, %s, %s, %s, %s, %s::int))"
    " select public.observation_add(k, ar, th, si, w,"
    " internal.school_day((select tenant_id from child where id = k), now()) - d, 'typed', null) as id from a"
)


def notes(c, kid):
    return c.execute("select * from public.observations_of(%s)", (kid,)).fetchall()


def refused(c, call, args, words):
    c.execute("savepoint s")
    with pytest.raises(psycopg.errors.RaiseException, match=words):
        c.execute(call, args)
    c.execute("rollback to savepoint s")


def test_a_note_is_kept_with_its_area_colour_and_writer(c):
    kid = child(c)
    rows.asking_as(c, person(c, "coordinator"))
    add(c, kid, "curiosity", "asks_why", "green", "Asked what lived in the snail shell")
    [n] = notes(c, kid)
    assert (n["area"], n["theme"], n["signal"], n["words"], n["by_me"]) == (
        "curiosity",
        "asks_why",
        "green",
        "Asked what lived in the snail shell",
        True,
    )
    assert n["pattern"] is False  # one note is never a label


def test_area_theme_words_and_day_are_checked(c):
    kid = child(c)
    rows.asking_as(c, person(c, "coordinator"))
    call = AT_SCHOOL_DAY
    refused(c, call, (kid, "nope", None, "green", "Kind to a friend", 0), "school's areas")
    refused(
        c, call, (kid, "curiosity", "pushes_in", "green", "Kind to a friend", 0), "theme is not in this area"
    )
    refused(c, call, (kid, "curiosity", None, "blue", "Kind to a friend", 0), "green, amber or red")
    refused(c, call, (kid, "curiosity", None, "green", "ok", 0), "a few words")
    refused(c, call, (kid, "curiosity", None, "green", "Kind to a friend", -1), "after today")
    refused(c, call, (kid, "curiosity", None, "green", "Kind to a friend", 40), "within a month")


def test_a_pattern_needs_three_notes_on_two_days(c):
    kid = child(c)
    rows.asking_as(c, person(c, "coordinator"))
    add(c, kid, days_ago=0)
    add(c, kid, days_ago=0)
    assert not any(n["pattern"] for n in notes(c, kid))  # two notes, one day
    add(c, kid, days_ago=0)
    assert not any(n["pattern"] for n in notes(c, kid))  # three notes, still one day
    add(c, kid, days_ago=5)
    newest = notes(c, kid)[0]
    assert (newest["same_n"], newest["same_days"], newest["pattern"]) == (4, 2, True)


def test_red_words_stay_with_those_who_mind_the_class_and_open_a_follow_up(c):
    kid = child(c)
    coordinator, teacher = person(c, "coordinator"), person(c, "educator")
    rows.asking_as(c, coordinator)
    red = add(c, kid, "self_control", "hurts_others", "red", "Pushed a classmate who fell")
    [n] = notes(c, kid)
    assert (n["follow_up"], n["may_close"], n["pattern"]) == ("open", True, False)
    # an educator who does not mind the class sees that there is one, not its words
    rows.asking_as(c, teacher)
    if c.execute("select public.my_reach('learning') as r").fetchone()["r"] == "all":
        [n] = notes(c, kid)
        assert n["words"] is None and n["may_close"] is False
    class_teacher(c, teacher, class_of(c, kid))
    [n] = notes(c, kid)
    assert n["words"] == "Pushed a classmate who fell" and n["may_close"] is True
    refused(c, "select public.observation_close(%s, '')", (red,), "what was done")
    c.execute("select public.observation_close(%s, 'Spoke with both families the same day')", (red,))
    assert notes(c, kid)[0]["follow_up"] == "closed"
    refused(c, "select public.observation_close(%s, 'again')", (red,), "already closed")


def test_a_note_is_never_changed_but_replaced_or_withdrawn(c):
    kid = child(c)
    rows.asking_as(c, person(c, "coordinator"))
    first = add(c, kid, "curiosity", None, "green", "Asked about snails")
    refused(c, "update pii.observation set words = 'x' where id = %s", (first,), "never changed")
    refused(c, "delete from pii.observation where id = %s", (first,), "never deleted")
    refused(
        c,
        "select public.observation_correct(%s, 'curiosity', null, 'green', 'Asked about snails and shells', '')",
        (first,),
        "say why",
    )
    c.execute(
        "select public.observation_correct(%s, 'curiosity', 'asks_why', 'green', 'Asked about snails and shells', 'more exact')",
        (first,),
    )
    [n] = notes(c, kid)
    assert (n["words"], n["theme"], n["corrected"]) == ("Asked about snails and shells", "asks_why", True)
    c.execute("select public.observation_withdraw(%s, 'wrong child')", (n["id"],))
    assert notes(c, kid) == []


def test_someone_who_cannot_see_the_child_cannot_write_or_read(c):
    kid = child(c)
    stranger = person(c, "educator")
    rows.asking_as(c, stranger)
    if c.execute("select public.my_reach('learning') as r").fetchone()["r"] == "all":
        pytest.skip("educators reach every child's learning in this school")
    refused(c, "select public.observations_of(%s)", (kid,), "not in a class you teach")
    refused(
        c,
        "select public.observation_add(%s, 'curiosity', null, 'green', 'Kind to a friend', current_date, 'typed', null)",
        (kid,),
        "not in a class you teach",
    )


def test_the_website_writes_the_table_only_through_the_doors(c):
    if not c.execute("select 1 from pg_roles where rolname = 'app_web'").fetchone():
        pytest.skip("no app_web role in this database")
    for right in ("SELECT", "INSERT", "UPDATE", "DELETE"):
        assert not c.execute(
            "select has_table_privilege('app_web', 'pii.observation', %s) as ok", (right,)
        ).fetchone()["ok"]
