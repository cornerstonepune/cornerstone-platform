"""Who reaches the family record (ADR 0143 item 7), read the way the website reads it (the role app_web, one sign-in
entry set as the person asking): a coordinator (the 'everything' group) sees every family, parent and programme and
may correct a programme; the class teacher of the child's own class sees and changes nothing; no one signed in sees
nothing. All rows are made up and rolled back."""

import os
import uuid

import pytest

from engine.core import db
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

TABLES = ("family", "parent", "pii.parent", "family_child", "year_programme", "pii.family_exception")


def _one(c, sql, *args):
    return c.execute(sql, args).fetchone()["id"]


@pytest.fixture
def school():
    with db.connect() as c:
        tag = uuid.uuid4().hex[:8]
        t = _one(c, "insert into tenant (slug, name) values (%s, 'F1 access') returning id", f"f1a-{tag}")
        camp = _one(c, "select id from campus where tenant_id = %s and name = 'Gurukul'", t)
        year = _one(
            c,
            "insert into academic_year (tenant_id, label, starts_on, ends_on)"
            " values (%s, '2026-27', current_date - 100, current_date + 200) returning id",
            t,
        )
        cls = _one(
            c,
            "insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section)"
            " values (%s, %s, %s, 'K2', 'F') returning id",
            t, camp, year,
        )  # fmt: skip
        child = _one(c, "insert into child (tenant_id, band, active) values (%s, 'K2', true) returning id", t)
        c.execute(
            "insert into enrolment (tenant_id, child_id, class_id, roll_no, from_date, recorded_by)"
            " values (%s, %s, %s, '1', current_date - 30, 'f1 access')",
            (t, child, cls),
        )
        fam = _one(c, "insert into family (tenant_id) values (%s) returning id", t)
        par = _one(
            c,
            "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
            t,
            fam,
        )
        c.execute(
            "insert into pii.parent (tenant_id, parent_id, first_name, phone) values (%s, %s, 'Made Up', '9000000001')",
            (t, par),
        )
        c.execute(
            "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)", (child, t, fam)
        )
        c.execute(
            "insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, intake, set_by,"
            " recorded_by) values (%s, %s, %s, 'K2', %s, 'continuing', 'file', 'f1 access')",
            (t, child, year, camp),
        )
        c.execute(
            "insert into pii.family_exception (tenant_id, family_id, first_name, reason) values (%s, %s, 'Made', 'daycare_only')",
            (t, fam),
        )
        entry = {}
        for who, role, klass in (("office", "coordinator", None), ("teacher", "class_teacher", cls)):
            staff = _one(
                c,
                "insert into staff (tenant_id, campus_id, active) values (%s, %s, true) returning id",
                t,
                camp,
            )
            email = f"f1a-{who}-{tag}@example.test"
            c.execute(
                "insert into pii.staff (tenant_id, staff_id, name, email) values (%s, %s, 'Made Up', %s)",
                (t, staff, email),
            )
            c.execute(
                "insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, valid_from, granted_by)"
                " values (%s, %s, %s, %s, current_date - 30, 'f1 access')",
                (t, staff, role, klass),
            )
            entry[who] = rows.a_person(c, email, "Made Up", "educator", tenant=t)["ask_as"]
        yield {"c": c, "tenant": t, "entry": entry}
        c.rollback()


def _as(s, who, query):
    c = s["c"]
    with c.transaction(force_rollback=True):
        c.execute("set local role app_web")
        if who:
            c.execute("select set_config('app.staff_id', %s, true)", (s["entry"][who],))
        return c.execute(query).fetchone()["n"]


def test_the_office_sees_every_table_of_the_family_record(school):
    for t in TABLES:
        assert (
            _as(school, "office", f"select count(*) as n from {t} where tenant_id = '{school['tenant']}'")
            == 1
        ), t


def test_the_childs_own_class_teacher_and_no_one_signed_in_see_nothing(school):
    for who in ("teacher", None):
        for t in TABLES:
            assert _as(school, who, f"select count(*) as n from {t}") == 0, (who, t)


def test_only_the_office_may_correct_a_programme(school):
    fix = (
        "with u as (update year_programme set set_by = 'office', note = 'moved', recorded_by = 'x'"
        f" where tenant_id = '{school['tenant']}' returning 1) select count(*) as n from u"
    )
    assert _as(school, "teacher", fix) == 0
    assert _as(school, "office", fix) == 1
