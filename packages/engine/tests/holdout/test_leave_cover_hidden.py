"""Leave and cover (SO-leave, ADR 0167): the rules the database holds. Hidden: access (who decides), staff data and the
database's own refusals. Every person is made up; rolled back."""

import os
from datetime import time, timedelta

import psycopg
import pytest

from engine.core import db
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _staff(c, s, role="educator"):
    return c.execute(
        "insert into staff (tenant_id, campus_id, role_code) values (%s, %s, %s) returning id",
        (s["tenant"], s["gurukul"], role),
    ).fetchone()["id"]


def _class(c, s, label, grade):
    return c.execute(
        "insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section, label)"
        " values (%s, %s, %s, %s, 'A', %s) returning id",
        (s["tenant"], s["gurukul"], s["year"], grade, label),
    ).fetchone()["id"]


def _lesson(c, s, klass, on, staff, ord_=1):
    day = c.execute(
        "insert into school_day (tenant_id, campus_id, on_date, kind) values (%s, %s, %s, 'teaching')"
        " on conflict (tenant_id, campus_id, on_date) do update set kind = excluded.kind returning id",
        (s["tenant"], s["gurukul"], on),
    ).fetchone()["id"]
    period = c.execute(
        "insert into period (tenant_id, grade_code, ord, starts_at, label) values (%s, 'G2', %s, %s, %s) returning id",
        (s["tenant"], ord_ + 50, time(9 + ord_), f"Test period {ord_}"),
    ).fetchone()["id"]
    c.execute(
        "insert into session (tenant_id, school_class_id, school_day_id, period_id, subject_code, led_by_staff_id)"
        " values (%s, %s, %s, %s, null, %s)",
        (s["tenant"], klass, day, period, staff),
    )


def _ask(c, staff, start, end, part="whole", kind="sick"):
    return c.execute(
        "select leave_ask(%s, %s, %s, %s, %s, null) as id", (staff, start, end, part, kind)
    ).fetchone()["id"]


def _decide(c, req, status, actor, reason=None):
    c.execute("select leave_decide(%s, %s, %s, %s, 'a test')", (req, status, reason, actor))


def _status(c, req):
    return c.execute("select status, reason from leave_request where id = %s", (req,)).fetchone()


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        today = c.execute("select internal.school_day(%s, now()) as d", (s["tenant"],)).fetchone()["d"]
        s["mon"] = today + timedelta(days=7 - today.weekday())  # next Monday
        s["bina"] = _staff(c, s)
        s["asha"] = _staff(c, s, "coordinator")
        s["gopal"] = _staff(c, s)
        s["k2"] = _class(c, s, "K2-T", "K2")
        s["g2"] = _class(c, s, "G2-T", "G2")
        c.execute(
            "insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, valid_from, granted_by)"
            " values (%s, %s, 'class_teacher', %s, %s, 'a test')",
            (s["tenant"], s["bina"], s["k2"], today - timedelta(days=90)),
        )
        yield c, s
        c.rollback()


def test_a_request_waits_until_a_coordinator_approves_it(school):
    c, s = school
    req = _ask(c, s["bina"], s["mon"], s["mon"] + timedelta(days=1))
    assert _status(c, req)["status"] == "waiting"
    _decide(c, req, "approved", s["asha"])
    assert _status(c, req)["status"] == "approved"


def test_nobody_decides_their_own_and_an_educator_decides_nobodys(school):
    c, s = school
    req = _ask(c, s["bina"], s["mon"], s["mon"])
    for actor in (s["bina"], s["gopal"]):
        with pytest.raises(psycopg.Error):
            with c.transaction():
                _decide(c, req, "approved", actor)
    mine = _ask(c, s["asha"], s["mon"], s["mon"])
    with pytest.raises(psycopg.Error):
        with c.transaction():
            _decide(c, mine, "approved", s["asha"])
    # a coordinator by grant, not by their own role, decides too
    c.execute(
        "insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)"
        " values (%s, %s, 'head', current_date - 1, 'a test')",
        (s["tenant"], s["gopal"]),
    )
    _decide(c, req, "approved", s["gopal"])
    assert _status(c, req)["status"] == "approved"


def test_decided_once_a_decline_says_why_and_only_the_asker_withdraws(school):
    c, s = school
    req = _ask(c, s["bina"], s["mon"], s["mon"])
    with pytest.raises(psycopg.Error):
        with c.transaction():
            _decide(c, req, "declined", s["asha"], "  ")
    _decide(c, req, "declined", s["asha"], "Sports Day rehearsal that day")
    assert dict(_status(c, req)) == {"status": "declined", "reason": "Sports Day rehearsal that day"}
    with pytest.raises(psycopg.Error):
        with c.transaction():
            _decide(c, req, "approved", s["asha"])
    other = _ask(c, s["bina"], s["mon"] + timedelta(days=2), s["mon"] + timedelta(days=2))
    with pytest.raises(psycopg.Error):
        with c.transaction():
            _decide(c, other, "withdrawn", s["asha"])
    _decide(c, other, "withdrawn", s["bina"])
    assert _status(c, other)["status"] == "withdrawn"


def test_overlapping_days_a_half_day_over_two_days_and_backward_dates_are_refused(school):
    c, s = school
    _ask(c, s["bina"], s["mon"], s["mon"] + timedelta(days=2))
    for start, end, part in [
        (s["mon"] + timedelta(days=1), s["mon"] + timedelta(days=4), "whole"),
        (s["mon"] + timedelta(days=7), s["mon"] + timedelta(days=8), "first_half"),
        (s["mon"] + timedelta(days=9), s["mon"] + timedelta(days=8), "whole"),
    ]:
        with pytest.raises(psycopg.Error):
            with c.transaction():
                _ask(c, s["bina"], start, end, part)
    assert _ask(c, s["bina"], s["mon"] + timedelta(days=7), s["mon"] + timedelta(days=7), "first_half")


def test_gaps_are_the_class_educators_class_and_the_classes_of_their_lessons_only_once_approved(school):
    c, s = school
    tue = s["mon"] + timedelta(days=1)
    _lesson(c, s, s["g2"], tue, s["bina"], 1)
    _lesson(c, s, s["g2"], tue, s["bina"], 2)
    req = _ask(c, s["bina"], s["mon"], tue)

    def gaps():
        rows = c.execute("select * from leave_gaps(%s, %s, %s)", (s["tenant"], s["mon"], tue)).fetchall()
        return {
            (r["on_date"], r["class_id"]): (r["class_educator"], r["lessons"], r["covered_by"]) for r in rows
        }

    assert gaps() == {}
    _decide(c, req, "approved", s["asha"])
    assert gaps() == {
        (s["mon"], s["k2"]): (True, 0, []),
        (tue, s["k2"]): (True, 0, []),
        (tue, s["g2"]): (False, 2, []),
    }


def test_a_cover_is_a_one_day_cover_grant_and_never_someone_on_leave(school):
    c, s = school
    req = _ask(c, s["bina"], s["mon"], s["mon"])
    _decide(c, req, "approved", s["asha"])
    grant = c.execute(
        "select cover_name(%s, %s, %s, %s, 'Asha Almond') as id", (s["k2"], s["mon"], s["gopal"], s["asha"])
    ).fetchone()["id"]
    g = c.execute("select * from staff_role_grant where id = %s", (grant,)).fetchone()
    assert (g["role_code"], g["valid_from"], g["valid_to"], g["school_class_id"]) == (
        "cover_educator", s["mon"], s["mon"], s["k2"])  # fmt: skip
    row = c.execute(
        "select covered_by from leave_gaps(%s, %s, %s)", (s["tenant"], s["mon"], s["mon"])
    ).fetchone()
    assert row["covered_by"] == [s["gopal"]]
    # the next day is not covered by that grant
    tue = s["mon"] + timedelta(days=1)
    req2 = _ask(c, s["bina"], tue, tue)
    _decide(c, req2, "approved", s["asha"])
    assert c.execute("select covered_by from leave_gaps(%s, %s, %s)", (s["tenant"], tue, tue)).fetchone()[
        "covered_by"] == []  # fmt: skip
    away = _ask(c, s["gopal"], tue, tue)
    _decide(c, away, "approved", s["asha"])
    with pytest.raises(psycopg.Error):
        with c.transaction():
            c.execute(
                "select cover_name(%s, %s, %s, %s, 'Asha Almond')", (s["k2"], tue, s["gopal"], s["asha"])
            )
    with pytest.raises(psycopg.Error):
        with c.transaction():
            c.execute(
                "select cover_name(%s, %s, %s, %s, 'Asha Almond')",
                (s["k2"], s["mon"] - timedelta(days=14), s["gopal"], s["asha"]),
            )
    # only a person who decides leave names a cover: an educator naming themselves (or anyone) is refused
    with pytest.raises(psycopg.Error, match="only a coordinator names a cover"):
        with c.transaction():
            c.execute(
                "select cover_name(%s, %s, %s, %s, 'Bina Basil')",
                (s["g2"], s["mon"], s["bina"], s["bina"]),
            )


def test_the_website_cannot_write_the_table_except_through_the_doors(school):
    c, s = school
    rows = c.execute(
        "select privilege_type from information_schema.role_table_grants"
        " where grantee = 'app_web' and table_name = 'leave_request'"
    ).fetchall()
    if rows:  # the role exists where the site runs
        assert {r["privilege_type"] for r in rows} == {"SELECT"}
