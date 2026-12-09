"""`engine curriculum units` (engine/curriculum/units.py, ADR 0195 item 2; issue #1366): units by code from the school's own
headings. A school made for the test (scope, units config, objectives), rolled back."""

import json
import os
import uuid

import pytest

from engine.core import db
from engine.curriculum import units
from engine.curriculum.link_questions import NotInScope

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

UNITS_CFG = {"refer_pattern": "^same unit as (LO-[A-Z0-9-]+)$", "not_units": ["Projects"]}


def _lo(c, t, code, unit, band="G1", subject="NUM", retired=False):
    c.execute(
        "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source_text,"
        " retired) values (%s, %s, %s, 'Maths', %s, %s, 'counts', 'Procedural', 'Counts', %s)",
        (t, code, band, subject, unit, retired),
    )


@pytest.fixture
def school():
    with db.connect() as c:
        t = c.execute(
            "insert into tenant (slug, name) values (%s, 'Units check') returning id",
            (f"cu-{uuid.uuid4().hex[:8]}",),
        ).fetchone()["id"]
        for key, val in (
            ("curriculum.scope", '{"subject": "NUM", "grades": ["G1", "G2"]}'),
            ("curriculum.units", None),
        ):
            c.execute(
                "insert into config (tenant_id, key, value, description) values (%s, %s, %s::jsonb, 'test')"
                " on conflict (tenant_id, key) do update set value = excluded.value",
                (t, key, val or json.dumps(UNITS_CFG)),
            )
        c.execute(
            "insert into subject (tenant_id, code, name) values (%s, 'NUM', 'Maths'), (%s, 'ENG', 'English')",
            (t, t),
        )
        _lo(c, t, "LO-G1-0001", "Money")
        _lo(c, t, "LO-G1-0002", "Time")
        _lo(c, t, "LO-G1-0003", "  Money ")
        _lo(c, t, "LO-G1-0004", "Projects")
        _lo(c, t, "LO-G1-0005", "same unit as LO-G1-0002")
        _lo(c, t, "LO-G1-0006", "same unit as LO-G1-0004")
        _lo(c, t, "LO-G1-0007", "same unit as LO-G1-0099")
        _lo(c, t, "LO-G1-0008", "Money", retired=True)
        _lo(c, t, "LO-G1-0009", "Fractions", subject="ENG")
        _lo(c, t, "LO-G2-0001", "Money", band="G2")
        yield c, t
        c.rollback()


def _placed(c, t):
    return {
        r["code"]: (r["unit_code"], r["unit_ord"])
        for r in c.execute(
            "select code, unit_code, unit_ord from learning_objective where tenant_id = %s and unit_code is not null",
            (t,),
        )
    }


def test_groups_by_heading_in_code_order(school):
    c, t = school
    p = units.plan(c, t, "G1")
    assert [(u.code, u.title, u.los) for u in p.units] == [
        ("U-G1-01", "Money", ["LO-G1-0001", "LO-G1-0003"]),
        ("U-G1-02", "Time", ["LO-G1-0002", "LO-G1-0005"]),  # 0005 takes 0002's heading
    ]


def test_not_units_unresolved_retired_other_subject_and_grade_are_left_out(school):
    c, t = school
    p = units.plan(c, t, "G1")
    assert [code for code, _ in p.unplaced] == ["LO-G1-0004", "LO-G1-0006", "LO-G1-0007"]
    placed = {lo for u in p.units for lo in u.los}
    assert not placed & {"LO-G1-0008", "LO-G1-0009", "LO-G2-0001"}


def test_a_grade_out_of_scope_is_refused(school):
    c, t = school
    with pytest.raises(NotInScope):
        units.plan(c, t, "G9")


def test_apply_places_and_a_second_run_makes_nothing(school):
    c, t = school
    units.apply(c, t, units.plan(c, t, "G1"), "a@b.c")
    assert _placed(c, t) == {
        "LO-G1-0001": ("U-G1-01", 1),
        "LO-G1-0003": ("U-G1-01", 2),
        "LO-G1-0002": ("U-G1-02", 1),
        "LO-G1-0005": ("U-G1-02", 2),
    }
    row = c.execute(
        "select made_by, status from curriculum_unit where tenant_id = %s and code = 'U-G1-01'", (t,)
    ).fetchone()
    assert (row["made_by"], row["status"]) == (units.MADE_BY, "draft")
    again = units.plan(c, t, "G1")
    assert again.units == []


def test_a_new_objective_joins_its_existing_unit_and_never_moves_a_placed_one(school):
    c, t = school
    units.apply(c, t, units.plan(c, t, "G1"), "a@b.c")
    before = _placed(c, t)
    _lo(c, t, "LO-G1-0010", "Money")
    _lo(c, t, "LO-G1-0011", "Decimals")
    c.execute(
        "update learning_objective set unit = 'Time' where tenant_id = %s and code = 'LO-G1-0001'", (t,)
    )
    p = units.plan(c, t, "G1")
    assert [(u.code, u.new, u.los) for u in p.units] == [
        ("U-G1-01", False, ["LO-G1-0010"]),
        ("U-G1-03", True, ["LO-G1-0011"]),
    ]
    units.apply(c, t, p, "a@b.c")
    after = _placed(c, t)
    assert {k: v for k, v in after.items() if k in before} == before
    assert after["LO-G1-0010"] == ("U-G1-01", 3)


def test_revert_clears_and_deletes(school):
    c, t = school
    run = units.apply(c, t, units.plan(c, t, "G1"), "a@b.c")
    assert units.revert(c, t, run) == (4, 2, [])
    assert _placed(c, t) == {}
    assert (
        c.execute("select count(*) as n from curriculum_unit where tenant_id = %s", (t,)).fetchone()["n"] == 0
    )


def test_revert_skips_a_unit_a_lesson_references(school):
    c, t = school
    run = units.apply(c, t, units.plan(c, t, "G1"), "a@b.c")
    part = '{"steps": ["x"], "minutes": 4}'
    c.execute(
        "insert into lesson (tenant_id, code, unit_code, lo_code, ord, title, outcome, engage_kind, engage, understand,"
        " connect, minutes, as_made, made_by) values (%s, 'L1', 'U-G1-01', 'LO-G1-0001', 1, 't', 'o', 'game', %s, %s, %s,"
        " 30, '{}', 'x')",
        (t, part, part, part),
    )
    cleared, deleted, kept = units.revert(c, t, run)
    assert (cleared, deleted) == (2, 1)
    assert kept == ["U-G1-01 (a lesson holds it)"]
    assert _placed(c, t)["LO-G1-0001"] == ("U-G1-01", 1)
