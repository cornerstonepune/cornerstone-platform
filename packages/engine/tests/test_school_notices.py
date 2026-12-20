"""School notices (ADR 0193), read and written the way the website does (role app_web): a notice is written once and only ever
withdrawn, never deleted; a parent reads only their own children's grades' and the whole school's notices, never a withdrawn, an
expired or another school's; the right `notices` is the Owner's, Head's, Coordinator's and Office's by default. Made-up rows,
rolled back."""

import os
import uuid
from datetime import timedelta

import psycopg
import pytest

from engine.core import db
from tests import parent_desk_rows as desk

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def school():
    with db.connect() as c:
        s = desk.a_desk_school(c)
        s["staff"] = c.execute(
            "select staff_id from pii.staff where tenant_id = %s limit 1", (s["tenant"],)
        ).fetchone()["staff_id"]
        # both children are in K2 this year: a child's grade lives only in year_programme (ADR 0217, child.band dropped)
        c.execute(
            "insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, intake, set_by,"
            " recorded_by) select y.tenant_id, k.id, y.id, 'K2', (select id from campus where tenant_id = y.tenant_id"
            " and name = 'Gurukul'), 'continuing', 'file', 'notices test' from academic_year y,"
            " unnest(array[%s, %s]::uuid[]) k(id) where y.tenant_id = %s",
            (s["a"]["child"], s["b"]["child"], s["tenant"]),
        )
        yield s
        c.rollback()


def put(s, title, *, grades=None, on=None, until="current_date + 5", tenant=None, staff=None):
    return (
        s["c"]
        .execute(
            f"insert into school_notice (tenant_id, title, body, on_date, until_date, grades, published_by)"
            f" values (%s, %s, 'Words', %s, {until}, %s, %s) returning id",
            (tenant or s["tenant"], title, on, grades, staff or s["staff"]),
        )
        .fetchone()["id"]
    )


def titles(s, parent=None):
    rows = desk.as_web(s, None, "select title from pii.parent_notices(%s)", (parent or s["a"]["parent"],))
    return [r["title"] for r in rows]


def test_a_notice_is_only_ever_withdrawn_never_changed_or_deleted(school):
    c = school["c"]
    n = put(school, "Annual day")
    for bad in (
        "update school_notice set title = 'Other' where id = %s",
        "delete from school_notice where id = %s",
        "update school_notice set grades = '{G3}' where id = %s",
    ):
        with pytest.raises(psycopg.errors.RaiseException):
            with c.transaction(force_rollback=True):
                c.execute(bad, (n,))
    with pytest.raises(psycopg.errors.RaiseException):
        with c.transaction(force_rollback=True):
            c.execute("truncate school_notice")
    c.execute(
        "update school_notice set withdrawn_at = now(), withdrawn_by = %s where id = %s", (school["staff"], n)
    )
    with pytest.raises(psycopg.errors.RaiseException):  # once
        with c.transaction(force_rollback=True):
            c.execute("update school_notice set withdrawn_at = now() + interval '1 day' where id = %s", (n,))


def test_the_last_day_defaults_to_the_events_day_else_thirty_days(school):
    c = school["c"]
    a = c.execute(
        "select until_date - current_date as d from school_notice where id = %s",
        (put(school, "News", until="null"),),
    ).fetchone()["d"]
    b = c.execute(
        "select until_date - on_date as d from school_notice where id = %s",
        (put(school, "Event", on="2031-02-03", until="null"),),
    ).fetchone()["d"]
    assert a in (29, 30, 31) and b == 0  # the school's day may be a day from the server's


def test_a_parent_reads_only_their_own_grades_and_the_whole_school(school):
    put(school, "Whole school")
    put(school, "For K2", grades=["K2"])
    put(school, "For Grade 3", grades=["G3"])
    assert sorted(titles(school)) == ["For K2", "Whole school"]
    assert sorted(titles(school, school["b"]["parent"])) == ["For K2", "Whole school"]


def test_never_a_withdrawn_an_expired_or_another_schools_notice(school):
    c = school["c"]
    gone = put(school, "Withdrawn")
    c.execute(
        "update school_notice set withdrawn_at = now(), withdrawn_by = %s where id = %s",
        (school["staff"], gone),
    )
    put(school, "Expired", until="current_date - 1")
    t2 = c.execute(
        "insert into tenant (slug, name) values (%s, 'Other school') returning id",
        (f"n-{uuid.uuid4().hex[:8]}",),
    ).fetchone()["id"]
    st2 = c.execute(
        "insert into staff (tenant_id, campus_id) values (%s, (select id from campus where tenant_id = %s limit 1)) returning id",
        (t2, t2),
    ).fetchone()["id"]
    put(school, "Another school's", tenant=t2, staff=st2)
    put(school, "Live")
    assert titles(school) == ["Live"]


def test_events_come_first_by_day_then_news_newest_first(school):
    put(school, "Old news")
    put(school, "Later event", on="2031-03-01", until="date '2031-03-01'")
    put(school, "Sooner event", on="2031-02-01", until="date '2031-02-01'")
    put(school, "New news")
    # the fixture's school day is today: events past today still show only while until_date has not gone, so read the order of those that do
    got = titles(school)
    assert (
        got.index("Sooner event")
        < got.index("Later event")
        < min(got.index("Old news"), got.index("New news"))
    )


def test_a_family_with_no_child_in_school_has_none(school):
    c = school["c"]
    put(school, "Whole school")
    fam = c.execute(
        "insert into family (tenant_id) values (%s) returning id", (school["tenant"],)
    ).fetchone()["id"]
    par = c.execute(
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
        (school["tenant"], fam),
    ).fetchone()["id"]
    assert titles(school, par) == []


def test_the_office_publishes_counts_and_withdraws_an_educator_cannot(school):
    s = school
    n = desk.as_web(s, "office", "select notice_publish('Annual day', 'Words', null, null, '{K2}') as id")[0][
        "id"
    ]
    assert n
    assert desk.as_web(s, "office", "select notice_families('{K2}') as n")[0]["n"] == 2
    assert desk.as_web(s, "office", "select notice_families('{G3}') as n")[0]["n"] == 0
    assert desk.as_web(s, "office", "select notice_families(null) as n")[0]["n"] == 2
    for who in ("teacher", "special"):
        with pytest.raises(psycopg.errors.RaiseException):
            desk.as_web(s, who, "select notice_publish('No', 'Words', null, null, null)")
        with pytest.raises(psycopg.errors.RaiseException):
            desk.as_web(s, who, "select notice_families(null)")
    for bad in (
        "select notice_publish('', 'Words', null, null, null)",
        "select notice_publish('T', 'Words', null, null, '{ZZ}')",
        "select notice_publish('T', 'Words', null, current_date - 1, null)",
    ):
        with pytest.raises(psycopg.errors.RaiseException):
            desk.as_web(s, "office", bad)


def test_the_website_cannot_write_or_delete_a_notice_itself(school):
    put(school, "Words")
    for q in (
        "insert into school_notice (tenant_id, title, body, until_date, published_by) select tenant_id, 'x', 'y', current_date, id from staff limit 1",
        "update school_notice set title = 'x'",
        "delete from school_notice",
    ):
        with pytest.raises(psycopg.errors.Error):
            desk.as_web(school, "office", q)


def test_an_event_dated_in_the_past_is_refused_today_and_later_are_not(school):
    # the school's own day (Pune), which can differ from the server's current_date around midnight UTC
    today = (
        school["c"].execute("select internal.school_day(%s, now()) as d", (school["tenant"],)).fetchone()["d"]
    )
    for on, until in ((today - timedelta(1), None), (today - timedelta(1), today + timedelta(3))):
        with pytest.raises(psycopg.errors.RaiseException, match="cannot be before today"):
            desk.as_web(school, "office", "select notice_publish('T', 'Words', %s, %s, null)", (on, until))
    for on in (today, today + timedelta(9)):
        got = desk.as_web(
            school, "office", "select notice_publish('T', 'Words', %s, null, null) as id", (on,)
        )
        assert got[0]["id"]


def test_the_backfill_leaves_a_role_still_at_empty_rights_to_its_defaults(school):
    c = school["c"]
    c.execute("update role set rights = '{}' where tenant_id = %s and code = 'office'", (school["tenant"],))
    c.execute("select internal.role_rights(%s)", (school["tenant"],))
    got = c.execute(
        "select rights from role where tenant_id = %s and code = 'office'", (school["tenant"],)
    ).fetchone()["rights"]
    assert "notices" in got and "fees" in got
