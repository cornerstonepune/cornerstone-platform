"""The shortlist of `engine curriculum link-questions` is widened to the same unit (issue #1357).

Built on the school of test_curriculum_link_questions.py (rolled back): one more kind, SL, whose registry skill leads to
objectives A and C of Grade 1 in unit SL-U. B is in the same unit, grade and subject but not under the registry skill, so
only the widening finds it. D (Grade 2), E (retired), F (another subject) and G (another unit) are never added."""

import json
import os

import pytest

from engine.curriculum import link_questions as lq
from tests import rows
from tests.test_curriculum_link_questions import _kind, school  # noqa: F401  (the fixture)

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _lo(c, t, code, band="G1", unit="SL-U", subject="NUM", retired=False):
    c.execute(
        "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source_text,"
        " retired) values (%s, %s, %s, 'Maths', %s, %s, %s, 'Procedural', 'a line', %s)",
        (t, code, band, subject, unit, f"objective {code}", retired),
    )


def _cap(c, t, n):
    c.execute(
        "insert into config (tenant_id, key, value) values (%s, %s, %s)"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (t, lq.MAX_SHORTLIST_KEY, json.dumps(n)),
    )


@pytest.fixture
def sl(school):  # noqa: F811
    c, t = school["c"], school["t"]
    _kind(
        c, t, "SL", "RLQ4", rows.a_registry_skill(c, t, "NUM.OPS.03"), [("LO-SL-A", "G1"), ("LO-SL-C", "G1")]
    )
    c.execute(
        "update learning_objective set unit = 'SL-U' where tenant_id = %s and code like 'LO-SL-%%'", (t,)
    )
    c.execute(
        "insert into subject (tenant_id, code, name) values (%s, 'SLX', 'Other') on conflict do nothing", (t,)
    )
    _lo(c, t, "LO-SL-B")
    _lo(c, t, "LO-SL-D", band="G2")
    _lo(c, t, "LO-SL-E", retired=True)
    _lo(c, t, "LO-SL-F", subject="SLX")
    _lo(c, t, "LO-SL-G", unit="SL-OTHER")
    return school


def _sl(c, t):
    kinds, _ = lq.plan(c, t, "G1")
    return next(k for k in kinds if k.skill_set_code == "LQ.SL")


def test_the_registry_candidates_are_widened_by_the_units_other_objectives_of_the_grade(sl):
    k = _sl(sl["c"], sl["t"])
    assert [o["code"] for o in k.options] == ["LO-SL-A", "LO-SL-C", "LO-SL-B"]  # registry first, then by code
    assert k.cut == 0


def test_the_cap_keeps_registry_candidates_first_and_the_run_says_it_cut(sl):
    c, t = sl["c"], sl["t"]
    _cap(c, t, 2)
    k = _sl(c, t)
    assert [o["code"] for o in k.options] == ["LO-SL-A", "LO-SL-C"] and k.cut == 2
    _cap(c, t, 1000)
    c.execute(
        "update learning_objective set code = 'LO-SL-0' where tenant_id = %s and code = 'LO-SL-B'", (t,)
    )
    _cap(c, t, 3)
    assert [o["code"] for o in _sl(c, t).options] == [
        "LO-SL-A",
        "LO-SL-C",
        "LO-SL-0",
    ]  # same-unit by code after


def test_a_cut_is_a_fault_of_the_run(sl):
    c, t = sl["c"], sl["t"]
    _cap(c, t, 2)
    asked = []

    def ask(purpose, variables, about):
        asked.append(variables["options"])
        if purpose.endswith(".validate"):
            return {"verdict": "pass", "faults": []}
        return {"choice": ["LO-SL-A"], "reason": "r", "confidence": "high", "assumption": ""}

    c.execute("update question_objective set status = 'retired' where tenant_id = %s", (t,))
    for name in ("ONE", "MANY", "NONE"):  # leave only the SL kind to run
        c.execute(
            "insert into config (tenant_id, key, value) values (%s, %s, 'true') on conflict do nothing",
            (t, f"curriculum.gap.kind.LQ.{name}.LQ.{name}.T"),
        )
    rep = lq.link(c, t, "G1", ask, max_rupees=1000)
    assert "LQ.SL/LQ.SL.T: shortlist cut at 2" in rep.faults


def test_one_objective_is_by_code_and_two_are_chosen(sl):
    c, t = sl["c"], sl["t"]
    c.execute(
        "update learning_objective set unit = 'SL-ALONE' where tenant_id = %s and code = 'LO-SL-A'", (t,)
    )
    c.execute("delete from learning_objective_skill where tenant_id = %s and lo_code = 'LO-SL-C'", (t,))
    assert [o["code"] for o in _sl(c, t).options] == ["LO-SL-A"]
    assert lq.estimate(c, t, "G1").by_code >= 1
    c.execute("update learning_objective set unit = 'SL-U' where tenant_id = %s and code = 'LO-SL-A'", (t,))
    assert len(_sl(c, t).options) == 3  # A, and B and C of its unit: now to choose
