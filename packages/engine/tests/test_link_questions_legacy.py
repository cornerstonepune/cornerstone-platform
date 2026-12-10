"""Legacy questions reach an objective (9 Dec 2026, migration 20270322090000_legacy_questions_reach_an_objective).

A question made before skill sets has no `skill_set_code` and the template 'legacy'. Its kind is its rung's skill with
the template 'legacy': `link-questions` plans it like any kind, and `item_objective` reads its live link. The school of
test_curriculum_link_questions.py, rolled back."""

import json
import os

import pytest

from engine.curriculum import link_questions as lq
from tests import rows
from tests.test_curriculum_link_questions import school  # noqa: F401 (the fixture)

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _legacy(c, t, rung, n=2):
    for k in range(n):
        c.execute(
            "insert into item (tenant_id, item_key, template, rung_code, skill_codes, signal, fmt, spec, responses,"
            " difficulty) values (%s, %s, 'legacy', %s, %s, 'Procedural', 'bare_sum', %s, %s, 'Easy')",
            (
                t,
                f"lq/legacy/{rung}/{k}",
                rung,
                ["NUM.OPS.01"],
                json.dumps({"op": "+", "a": 7 + k, "b": 1}),
                json.dumps([{"rid": "a", "answer": 8 + k}]),
            ),  # fmt: skip
        )


def test_a_legacy_question_is_a_kind_of_its_rungs_skill_with_its_own_examples_and_shortlist(school):  # noqa: F811
    c, t = school["c"], school["t"]
    _legacy(c, t, "RLQ1")
    kinds, _ = lq.plan(c, t, "G1")
    got = {(k.skill_set_code, k.template): k for k in kinds}
    legacy = got[("LQ.ONE", "legacy")]
    assert ("LQ.ONE", "LQ.ONE.T") in got, "the skill set's own kind is still planned"
    assert len(legacy.inputs["examples"]) == 2 and all(
        "7" in e or "8" in e for e in legacy.inputs["examples"]
    )
    assert [o["code"] for o in legacy.options] == ["LO-LQ-A"], (
        "the rung's skill's shortlist, of the grade only"
    )


def test_a_live_legacy_link_reaches_the_legacy_questions_and_nothing_else(school):  # noqa: F811
    c, t = school["c"], school["t"]
    _legacy(c, t, "RLQ1")
    _legacy(c, t, "RLQ2", 1)  # another rung's legacy question: no link, no objective
    staff, _ = rows.a_member_of_staff(c)
    c.execute(
        "insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by, checked_by,"
        " signed_by, signed_at) values (%s, 'LQ.ONE', 'legacy', 'LO-LQ-A', 'live', 'code:shortlist', 'checker', %s, now())",
        (t, staff),
    )
    got = {
        r["item_key"]: r["lo_code"]
        for r in c.execute(
            "select i.item_key, io.lo_code from item i left join item_objective io on io.item_id = i.id"
            " where i.tenant_id = %s and i.template = 'legacy'",
            (t,),
        )
    }
    assert got == {"lq/legacy/RLQ1/0": "LO-LQ-A", "lq/legacy/RLQ1/1": "LO-LQ-A", "lq/legacy/RLQ2/0": None}
    kinds, skipped = lq.plan(c, t, "G1")
    assert ("LQ.ONE", "legacy") not in {(k.skill_set_code, k.template) for k in kinds} and skipped >= 1


def test_every_reader_of_a_live_link_reads_the_legacy_key(school):  # noqa: F811
    """The answer view and the child's objective window read the same key as `item_objective` (one rule, three readers)."""
    c = school["c"]
    bodies = {
        "evidence_objective": c.execute(
            "select pg_get_viewdef('evidence_objective'::regclass) as d"
        ).fetchone()["d"],
        "item_objective": c.execute("select pg_get_viewdef('item_objective'::regclass) as d").fetchone()["d"],
        "graph_level_window": c.execute(
            "select pg_get_functiondef('public.graph_level_window(uuid, boolean)'::regprocedure) as d"
        ).fetchone()["d"],
    }
    for name, body in bodies.items():
        assert "COALESCE(i.skill_set_code, s.code)" in body or "coalesce(i.skill_set_code, s.code)" in body, (
            name
        )
