"""Hidden cases of the subject sheet: no row refuses, too many examples refuse, a station never sees the exam, another
subject's topics never leak in."""

import os

import pytest

from engine.core import db
from engine.w1_bank import chain_sheet
from tests.rows import tenant
from tests.test_chain_sheet import a_made_up_subject

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def test_a_subject_with_no_sheet_row_is_refused_naming_the_key(conn):
    with pytest.raises(chain_sheet.SheetError, match="chain.sheet.ENG"):
        chain_sheet.sheet(conn, tenant(conn), "ENG", "G1")


def test_more_than_fifty_examples_is_refused(conn):
    t = tenant(conn)
    a_made_up_subject(conn, t, [{"line": f"L{i}", "objectives": ["O"]} for i in range(51)])
    with pytest.raises(chain_sheet.SheetError):
        chain_sheet.sheet(conn, t, "ZZZ", "G1")


def test_a_station_never_sees_the_exam(conn):
    t = tenant(conn)
    a_made_up_subject(conn, t)
    shown = chain_sheet.shown(chain_sheet.sheet(conn, t, "ZZZ", "G1"))
    assert "exam" not in shown and "An outcome." not in str(shown)


def test_a_grade_the_sheet_names_no_goals_for_has_no_competencies(conn):
    t = tenant(conn)
    a_made_up_subject(conn, t)
    assert chain_sheet.sheet(conn, t, "ZZZ", "G2")["competencies"] == []


def test_another_subjects_topics_never_appear(conn):
    t = tenant(conn)
    a_made_up_subject(conn, t)
    assert all(x["code"].startswith("ZZZ") for x in chain_sheet.sheet(conn, t, "ZZZ", "G1")["topics"])
