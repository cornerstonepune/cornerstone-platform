"""`engine curriculum link-questions` (engine/curriculum/link_questions.py, ADR 0195 items 3, 4, 8; issue #1305).

A school made for the test, rolled back: three kinds of Grade 1 maths question. LQ.ONE's skill leads to one Grade 1
objective (and one of Grade 2, which never counts), LQ.MANY's to two, LQ.NONE's to none. No model is called: a made-up
asker answers each kind from its own queue (prior art: test_skills.py, test_skill_machines.py). Every call is priced at
₹10 (config `skill.measured_inr_per_call`), so a code link's worst case is ₹10 and a choice's ₹40."""

import json
import os
import uuid

import pytest

from engine.core import db
from engine.curriculum import link_questions as lq
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

PASS = {"verdict": "pass", "faults": []}
SECRET = "MAKER-SECRET-REASON"


def fail(why):
    return {"verdict": "fail", "faults": [{"rule": "the doing", "why": why}]}


def pick(code, reason=SECRET):
    return {"choice": [code], "reason": reason, "confidence": "high", "assumption": ""}


def asker(**queues):
    """Answers each call from the queue of its kind's template (LQ.ONE.T → ONE=[...]); remembers every call."""
    asked: list[tuple[str, str, dict]] = []
    left = {k: list(v) for k, v in queues.items()}

    def ask(purpose, variables, about):
        kind = variables["inputs"]["template"].split(".")[1]
        asked.append((kind, purpose, variables))
        return left[kind].pop(0)

    ask.asked = asked  # type: ignore[attr-defined]
    return ask


def _id(c, sql, *args):
    return c.execute(sql, args).fetchone()["id"]


def _kind(c, t, name, rung, registry, objectives):
    """One engine skill of Grade 1 (rung `rung`) linked to `registry`, which sits over `objectives` ((code, band)), and
    three active questions of the kind (skill set LQ.<name>, template LQ.<name>.T)."""
    if registry:
        rows.a_registry_skill(c, t, registry)
    c.execute(
        "insert into skill (tenant_id, code, rung_code, name, learning_objective, difficulty, grade, descriptor,"
        " topic_code, registry_codes) values (%s, %s, %s, %s, 'adds', '{}', 'G1', 'adds', 'LQ', %s)",
        (t, f"LQ.{name}", rung, f"Kind {name}", [registry] if registry else []),
    )
    for code, band in objectives:
        c.execute(
            "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal,"
            " source_text) values (%s, %s, %s, 'Maths', 'NUM', %s, %s, 'Procedural', 'a line')"
            " on conflict do nothing",
            # #1357: one unit a kind, so widening adds none
            (t, code, band, f"Unit {name}", f"objective {code}"),
        )
        c.execute(
            "insert into learning_objective_skill (tenant_id, lo_code, skill_code) values (%s, %s, %s)",
            (t, code, registry),
        )
    for k in range(3):
        c.execute(
            "insert into item (tenant_id, item_key, template, rung_code, skill_codes, signal, fmt, spec, responses,"
            " skill_set_code, difficulty) values (%s, %s, %s, %s, %s, 'Procedural', 'bare_sum', %s, %s, %s, 'Easy')",
            (
                t,
                f"lq/{name}/{k}",
                f"LQ.{name}.T",
                rung,
                [registry or "NUM.OPS.01"],
                json.dumps({"op": "+", "a": 2 + k, "b": 3}),
                json.dumps([{"rid": "a", "answer": 5 + k}]),
                f"LQ.{name}",
            ),
        )


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        slug = f"lq-{uuid.uuid4().hex[:8]}"
        t = _id(c, "insert into tenant (slug, name) values (%s, 'Link questions') returning id", slug)
        monkeypatch.setenv("TENANT_SLUG", slug)
        for key, value in (
            ("curriculum.scope", None),  # copied from the oldest school, as a new school's settings are
            ("skill.measured_inr_per_call", {"claude-haiku-4-5": 10, "claude-opus-5-5": 10}),
        ):
            if value is None:
                c.execute(
                    "insert into config (tenant_id, key, value, description) select %s, key, value, description"
                    " from config where key = %s and tenant_id = (select id from tenant where slug = 'cornerstone-pune')"
                    " on conflict do nothing",
                    (t, key),
                )
            else:
                c.execute(
                    "insert into config (tenant_id, key, value) values (%s, %s, %s)"
                    " on conflict (tenant_id, key) do update set value = excluded.value",
                    (t, key, json.dumps(value)),
                )
        c.execute(
            "insert into subject (tenant_id, code, name) select %s, code, name from subject where code = 'NUM' limit 1"
            " on conflict do nothing",
            (t,),
        )
        c.execute(
            "insert into topic (tenant_id, code, subject_code, name, ord) values (%s, 'LQ', 'NUM', 'Adding', 1)",
            (t,),
        )
        _kind(c, t, "ONE", "RLQ1", "NUM.OPS.01", [("LO-LQ-A", "G1"), ("LO-LQ-X", "G2")])
        _kind(c, t, "MANY", "RLQ2", "NUM.OPS.02", [("LO-LQ-B", "G1"), ("LO-LQ-C", "G1")])
        _kind(c, t, "NONE", "RLQ3", None, [])
        yield {"c": c, "t": t}
        c.rollback()


def links(c, t):
    return {
        r["skill_set_code"]: r
        for r in c.execute(
            "select skill_set_code, template, lo_code, status, made_by, checked_by, reason, signed_by, signed_at"
            " from question_objective where tenant_id = %s",
            (t,),
        )
    }


def gap(c, t, name):
    r = c.execute(
        "select value from config where tenant_id = %s and key = %s",
        (t, f"curriculum.gap.kind.LQ.{name}.LQ.{name}.T"),
    ).fetchone()
    return r and r["value"]


def calls(ask, kind):
    return [(p, v) for k, p, v in ask.asked if k == kind]


def test_one_candidate_is_linked_by_code_and_checked_only_after_the_checker_passes(school):
    c, t = school["c"], school["t"]
    ask = asker(ONE=[PASS], MANY=[pick("LO-LQ-C"), PASS])
    rep = lq.link(c, t, "G1", ask)
    one = links(c, t)["LQ.ONE"]
    assert (one["template"], one["lo_code"], one["status"], one["made_by"]) == (
        "LQ.ONE.T",
        "LO-LQ-A",
        "checked",
        "code:shortlist",
    )
    assert one["checked_by"].startswith("skill.question-objective.validate")
    assert [p for p, _ in calls(ask, "ONE")] == [
        "skill.question-objective.validate"
    ]  # no maker call: code made it
    assert (rep.by_code, rep.checked) == (1, 2)


def test_several_candidates_go_to_the_chooser_and_the_checker_never_sees_its_reason(school):
    c, t = school["c"], school["t"]
    ask = asker(ONE=[PASS], MANY=[pick("LO-LQ-C"), PASS])
    rep = lq.link(c, t, "G1", ask)
    many = links(c, t)["LQ.MANY"]
    assert (many["lo_code"], many["status"]) == ("LO-LQ-C", "checked")
    assert many["made_by"].startswith("skill.question-objective v") and many["checked_by"] != many["made_by"]
    made = calls(ask, "MANY")
    assert [p for p, _ in made] == ["skill.question-objective", "skill.question-objective.validate"]
    assert {o.split(" | ")[0] for o in made[0][1]["options"].splitlines()} == {"LO-LQ-B", "LO-LQ-C"}
    assert SECRET not in json.dumps(made[1][1])
    assert len(made[0][1]["inputs"]["examples"]) == 2 and made[0][1]["inputs"]["grade"] == "G1"
    assert rep.chosen == 1


def test_refused_once_is_retried_with_the_reasons_and_can_then_pass(school):
    c, t = school["c"], school["t"]
    ask = asker(
        ONE=[PASS], MANY=[pick("LO-LQ-B"), fail("these questions add, B counts"), pick("LO-LQ-C"), PASS]
    )
    lq.link(c, t, "G1", ask)
    assert links(c, t)["LQ.MANY"]["lo_code"] == "LO-LQ-C" and links(c, t)["LQ.MANY"]["status"] == "checked"
    makers = [v for p, v in calls(ask, "MANY") if p == "skill.question-objective"]
    assert "B counts" in makers[1]["inputs"]["failures"] and "failures" not in makers[0]["inputs"]


def test_refused_twice_is_sent_back_with_the_reason_and_never_tried_a_third_time(school):
    c, t = school["c"], school["t"]
    ask = asker(
        ONE=[fail("A is about counting")],
        MANY=[pick("LO-LQ-B"), fail("wrong doing"), pick("LO-LQ-C"), fail("too far")],
    )
    rep = lq.link(c, t, "G1", ask)
    got = links(c, t)
    assert (got["LQ.MANY"]["status"], got["LQ.MANY"]["lo_code"]) == ("sent_back", "LO-LQ-C")
    assert "too far" in got["LQ.MANY"]["reason"]
    assert len(calls(ask, "MANY")) == 4
    assert got["LQ.ONE"]["status"] == "sent_back" and "counting" in got["LQ.ONE"]["reason"]
    assert len(calls(ask, "ONE")) == 1  # code would make the same link again: nothing to retry
    assert rep.sent_back == 2 and rep.checked == 0


def test_a_kind_with_no_candidate_goes_on_the_gap_list_with_its_reason_and_no_call(school):
    c, t = school["c"], school["t"]
    ask = asker(ONE=[PASS], MANY=[pick("LO-LQ-C"), PASS])
    rep = lq.link(c, t, "G1", ask)
    assert "LQ.NONE" not in links(c, t)
    reason = gap(c, t, "NONE")
    assert isinstance(reason, str) and reason.strip()
    assert calls(ask, "NONE") == [] and rep.gaps == 1


def test_the_estimate_prices_every_call_and_makes_none(school):
    c, t = school["c"], school["t"]
    est = lq.estimate(c, t, "G1")
    assert (est.kinds, est.by_code, est.to_choose, est.gaps, est.calls) == (3, 1, 1, 1, 3)
    assert (est.rupees, est.worst_rupees) == (30.0, 50.0)
    assert links(c, t) == {} and gap(c, t, "NONE") is None


def test_the_ceiling_stops_the_run_before_a_kind_could_pass_it(school):
    c, t = school["c"], school["t"]
    # MANY (₹40 worst) runs and spends ₹40; NONE costs nothing; ONE (₹10) would pass ₹45: left, never asked
    ask = asker(MANY=[pick("LO-LQ-B"), fail("x"), pick("LO-LQ-C"), fail("y")])
    rep = lq.link(c, t, "G1", ask, max_rupees=45)
    assert rep.left == 1 and rep.stopped and rep.rupees == 40.0
    assert calls(ask, "ONE") == [] and "LQ.ONE" not in links(c, t)


def test_a_second_run_repeats_nothing(school):
    c, t = school["c"], school["t"]
    lq.link(c, t, "G1", asker(ONE=[PASS], MANY=[pick("LO-LQ-C"), PASS]))
    before = links(c, t)
    again = asker()  # any call raises: nothing is left to ask
    rep = lq.link(c, t, "G1", again)
    assert again.asked == [] and rep.skipped == 3 and rep.kinds == 0
    assert links(c, t) == before


def test_a_sent_back_kind_waits_for_the_signer_and_is_not_asked_again(school):
    c, t = school["c"], school["t"]
    lq.link(c, t, "G1", asker(ONE=[fail("no")], MANY=[pick("LO-LQ-C"), PASS]))
    again = asker()
    assert lq.link(c, t, "G1", again).skipped == 3 and again.asked == []


def test_a_run_never_signs_or_makes_a_link_live(school):
    c, t = school["c"], school["t"]
    lq.link(c, t, "G1", asker(ONE=[PASS], MANY=[pick("LO-LQ-B"), fail("x"), pick("LO-LQ-C"), fail("y")]))
    got = links(c, t).values()
    assert {r["status"] for r in got} == {"checked", "sent_back"}
    assert all(r["signed_by"] is None and r["signed_at"] is None for r in got)


def test_the_grade_and_subject_come_from_the_schools_scope(school):
    c, t = school["c"], school["t"]
    scope = "update config set value = %s where tenant_id = %s and key = 'curriculum.scope'"
    c.execute(scope, (json.dumps({"subject": "NUM", "grades": ["G2"]}), t))
    ask = asker()
    with pytest.raises(lq.NotInScope):
        lq.link(c, t, "G1", ask)
    with pytest.raises(lq.NotInScope):
        lq.estimate(c, t, "G1")
    c.execute(scope, (json.dumps({"subject": "ENG", "grades": ["G1"]}), t))
    assert lq.estimate(c, t, "G1").kinds == 0
    assert ask.asked == []


def test_on_the_list_then_refused_then_off_the_list_is_sent_back_with_the_first_pick_and_no_gap(school):
    c, t = school["c"], school["t"]
    ask = asker(ONE=[PASS], MANY=[pick("LO-LQ-B"), fail("B counts"), pick("LO-NOT-LISTED")])
    rep = lq.link(c, t, "G1", ask)
    got = links(c, t)["LQ.MANY"]
    assert (got["status"], got["lo_code"]) == ("sent_back", "LO-LQ-B")
    assert gap(c, t, "MANY") is None and rep.gaps == 1 and rep.sent_back == 1  # the one gap is NONE's


def test_a_sent_back_by_code_rules_alone_has_no_checker_named(school):
    c, t = school["c"], school["t"]
    # try 1 picks off the list (no checker call), try 2 on the list and refused: the checker ran for it
    ask = asker(ONE=[PASS], MANY=[pick("LO-NOT-LISTED"), pick("LO-LQ-C"), fail("too far")])
    lq.link(c, t, "G1", ask)
    assert links(c, t)["LQ.MANY"]["checked_by"].startswith("skill.question-objective.validate")
    # try 1 on the list and refused, try 2 off the list: still the first checker ran
    c.execute("delete from question_objective where tenant_id = %s", (t,))
    c.execute("delete from config where tenant_id = %s and key like 'curriculum.gap.kind.%%'", (t,))
    lq.link(c, t, "G1", asker(ONE=[PASS], MANY=[pick("LO-LQ-B"), fail("no"), pick("LO-NOT-LISTED")]))
    assert links(c, t)["LQ.MANY"]["checked_by"].startswith("skill.question-objective.validate")


def test_no_checker_ran_leaves_checked_by_null(school):
    c, t = school["c"], school["t"]
    weak = {**pick("LO-LQ-B"), "choice": ["LO-LQ-B", "LO-LQ-C"]}  # first on the list; code refuses two picks
    lq.link(c, t, "G1", asker(ONE=[PASS], MANY=[weak, weak]))
    got = links(c, t)["LQ.MANY"]
    assert (got["status"], got["lo_code"], got["checked_by"]) == ("sent_back", "LO-LQ-B", None)


def test_the_ceiling_is_a_seeded_threshold_and_max_rupees_overrides_it(school):
    c, t = school["c"], school["t"]
    c.execute(
        "update config set value = '45' where tenant_id = %s and key = 'curriculum.link_questions.max_rupees'",
        (t,),
    )
    ask = asker(MANY=[pick("LO-LQ-B"), fail("x"), pick("LO-LQ-C"), fail("y")])
    rep = lq.link(c, t, "G1", ask)
    assert rep.left == 1 and "45" in rep.stopped
