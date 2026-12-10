"""The Curriculum Studio's engine (`engine.curriculum.studio`, ADR 0211): `builds` lists each build with what each step
made and how much of the machine's work people kept as is; `record_fix` keeps one human fix to a machine output. A step's
accuracy = machine-made rows with no fix / machine-made rows; none when it made no machine rows. Rows are the test's own
(tests/studio_rows.py), rolled back."""

import os

import pytest

from engine.core import db
from engine.curriculum import studio, studio_fix
from tests import rows, studio_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def _steps(conn, build_id):
    build = next(b for b in studio.builds(conn, rows.tenant(conn)) if b["id"] == build_id)
    return {s["key"]: s for s in build["steps"]}


def test_a_fix_to_one_of_two_machine_objectives_takes_the_step_from_all_kept_to_half(conn):
    made = studio_rows.a_build(conn)
    assert _steps(conn, made["id"])["objectives"]["accuracy"] == 1.0
    studio_fix.record_fix(
        conn,
        rows.tenant(conn),
        build_id=made["id"],
        step_key="objectives",
        target_table="learning_objective",
        target_key="TST-LO-1",
        kind="answer",
        before={"title": "the child can"},
        after={"title": "the child can add two 2-digit numbers"},
        by=made["staff"],
        prompt_version="skill.learning-objective v3",
    )
    assert _steps(conn, made["id"])["objectives"]["accuracy"] == 0.5


def test_only_a_step_that_calls_a_model_has_an_ai_kept_share_and_step_8_is_one(conn):
    """S8: step 5 (code) counts what it placed and keeps no "AI kept as is" share; step 8 asks a model to pick and check a
    kind's objective (link-questions), so it is an AI step and has one."""
    steps = _steps(conn, studio_rows.a_build(conn)["id"])
    assert (steps["units"]["kind"], steps["units"]["count"], steps["units"].get("accuracy")) == (
        "code",
        2,
        None,
    )
    assert (steps["questions"]["kind"], steps["questions"]["accuracy"]) == ("ai", 1.0)


def test_an_ai_steps_kept_share_is_also_given_for_each_prompt_version_that_made_its_rows(conn):
    """S2: lessons made by v1 (two) and v2 (one); a person fixed one of v1's, so v1 kept half and v2 all."""
    made = studio_rows.a_build(conn)
    t = rows.tenant(conn)
    conn.execute(
        "update lesson set made_by = 'skill.lesson v2' where tenant_id = %s and code = 'TST-L2'", (t,)
    )
    studio_fix.record_fix(
        conn,
        t,
        build_id=made["id"],
        step_key="lessons",
        target_table="lesson",
        target_key="TST-L1",
        kind="answer",
        before={"title": "T"},
        after={"title": "Rupee notes in the cash box"},
        by=made["staff"],
        prompt_version="skill.lesson v1",
    )
    lessons = _steps(conn, made["id"])["lessons"]
    assert lessons["by_version"] == [
        {"version": "skill.lesson v1", "made": 2, "kept": 1, "accuracy": 0.5},
        {"version": "skill.lesson v2", "made": 1, "kept": 1, "accuracy": 1.0},
    ]
    assert lessons["accuracy"] == 2 / 3
