"""Each stakeholder's seat (ADR 0199): the teaching roles that sit in the 'everything' group open no money or family
screen, and a Curriculum lead opens the teaching screens and Curriculum only. A new school starts so, and a role the
school saved on Roles and access is left as the school set it. Every person is made up; rolled back."""

import os

import pytest

from engine.core import db
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

MONEY_AND_FAMILIES = {"fees", "care", "receipts", "families", "notices", "setup", "roles"}
TEACHING = {
    "today",
    "work",  # Work (ADR 0260): one's own tasks, events and staff chat
    "register",
    "tickets",
    "timetable",
    "children",
    "assessments",
    "curriculum",
    "leave",
    "money",
    "stock",
}


def _rights(c, tenant, code):
    r = c.execute("select rights from role where tenant_id = %s and code = %s", (tenant, code)).fetchone()
    return set(r["rights"]) if r else None


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        yield c, s
        c.rollback()


@pytest.mark.parametrize("code", ["mentor", "special_educator", "curriculum_team"])
def test_a_teaching_role_in_the_whole_school_group_opens_no_money_or_family_screen(school, code):
    c, s = school
    rights = _rights(c, s["tenant"], code)
    # a special educator also reads a child's development and support needs (ADR 0234, right child_health): neither money nor family
    assert rights == TEACHING | ({"child_health"} if code == "special_educator" else set())
    assert not rights & MONEY_AND_FAMILIES


def test_a_curriculum_lead_opens_teaching_and_curriculum_and_nothing_of_money_families_or_tickets(school):
    c, s = school
    rights = _rights(c, s["tenant"], "curriculum_lead")
    assert rights == {
        "today",
        "timetable",
        "children",
        "assessments",
        "curriculum",
        "leave",
        "money",
        "stock",
        "work",
    }
    row = c.execute(
        "select access_group, label from role where tenant_id = %s and code = 'curriculum_lead'",
        (s["tenant"],),
    ).fetchone()
    assert row["access_group"] == "everything" and row["label"] == "Curriculum lead"


def test_the_leaders_and_the_office_keep_their_screens(school):
    c, s = school
    assert {"fees", "families", "care", "receipts", "notices"} <= _rights(c, s["tenant"], "head")
    assert {"fees", "families", "care", "receipts", "notices"} <= _rights(c, s["tenant"], "office")
    assert {"roles", "setup"} <= _rights(c, s["tenant"], "coordinator")


def test_a_role_the_school_saved_is_left_as_the_school_set_it(school):
    c, s = school
    c.execute(
        "update role set rights = %s where tenant_id = %s and code = 'mentor'",
        (["leave", "fees"], s["tenant"]),
    )
    c.execute(
        "insert into change_log (tenant_id, table_name, row_id, op, before, after, origin, reason)"
        " values (%s, 'role', 'mentor', 'update', '{}', '{}', 'a test', 'the school chose')",
        (s["tenant"],),
    )
    c.execute("select internal.role_rights(%s)", (s["tenant"],))
    assert _rights(c, s["tenant"], "mentor") == {"leave", "fees"}
