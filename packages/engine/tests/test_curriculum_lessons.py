"""`engine curriculum lessons` (engine/curriculum/lessons.py, ADR 0195 steps 6 and 9).

A school made for the test, rolled back: four Grade 2 objectives. A and B sit in unit U1, D in unit U2 (and has its lesson
already), C has no unit yet. B has one kind of question, with three confirmed wrong answers behind two named mistakes.
A made-up asker answers the lesson skill from a queue, per objective; every call is priced at ₹10."""

import json
import os
import uuid

import jsonschema
import psycopg
import pytest

from engine.core import db
from engine.curriculum import lessons
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

PASS = {"verdict": "pass", "faults": []}
WRITER, CHECKER = "skill.lesson", "skill.lesson.validate"


def fail(why):
    return {"verdict": "fail", "faults": [{"rule": "3. Steps are actions", "why": why}]}


def good(lo="LO-L-A", prior=(), mistake="new"):
    """A lesson that meets SKILL.md: Engage 4 min, Understand 20, Connect 11 (35 in all), no book before Connect."""
    return {
        "lo_code": lo,
        "title": "Adding two numbers with counters",
        "outcome": "The child can add two numbers within 20 using counters.",
        "prior": list(prior),
        "keywords": ["add", "total"],
        "engage_kind": "game",
        "engage": {"minutes": 4, "steps": ["Ask the children to fill a bus with counters"]},
        "understand": {
            "minutes": 20,
            "steps": ["Add four counters to six counters together", "Ask why the total is ten"],
        },
        "connect": {
            "minutes": 11,
            "steps": ["Children work in their maths book", "Ask each child one exit question"],
            "book_page": "",
        },
        "worked_examples": [{"part": "understand", "expr": "6 + 4", "answer": None}],
        "misconception": {
            "code": mistake,
            "says": "writes 6 + 4 = 64",
            "response": "Show ten counters in a row",
        },
        "materials": ["counters"],
        "minutes": 35,
        "sources_used": [lo],
        "confidence": "high",
        "assumption": "",
    }


def asker(**queues):
    """Answers each call from the queue of its objective (about); remembers every call. An empty queue raises."""
    asked: list[tuple[str, str, dict]] = []
    left = {k.replace("_", "-"): list(v) for k, v in queues.items()}

    def ask(purpose, variables, about):
        asked.append((about, purpose, variables))
        return left[about].pop(0)

    ask.asked = asked  # type: ignore[attr-defined]
    return ask


def _id(c, sql, *args):
    return c.execute(sql, args).fetchone()["id"]


def _lesson(c, t, lo, unit, status="checked"):
    part = json.dumps({"minutes": 4, "steps": ["x y z"]})
    c.execute(
        "insert into lesson (tenant_id, code, unit_code, lo_code, ord, title, outcome, engage_kind, engage, understand,"
        " connect, minutes, as_made, status, made_by, checked_by) values (%s, %s, %s, %s, 1, 'T', 'O', 'game', %s, %s,"
        " %s, 30, '{}', %s, 'a', 'b')",
        (t, f"{lo}.L1", unit, lo, part, part, part, status),
    )


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        slug = f"ls-{uuid.uuid4().hex[:8]}"
        t = _id(c, "insert into tenant (slug, name) values (%s, 'Lessons') returning id", slug)
        monkeypatch.setenv("TENANT_SLUG", slug)
        c.execute(
            "insert into config (tenant_id, key, value, description) select %s, key, value, description"
            " from config where key = 'curriculum.scope' and tenant_id = (select id from tenant where slug = 'cornerstone-pune')"
            " on conflict do nothing",
            (t,),
        )
        for key, value in (
            ("skill.measured_inr_per_call", {"claude-sonnet-5-5": 10, "claude-opus-5-5": 10}),
            (lessons.MAX_RUPEES_KEY, 300),
            (lessons.MINUTES_MIN_KEY, 30),
            (lessons.MINUTES_MAX_KEY, 45),
            (lessons.DRAFTS_KEY, False),  # the school's own value, not the seeded ADR 0202 flag
        ):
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
        for unit, ord_ in (("U1", 1), ("U2", 2)):
            c.execute(
                "insert into curriculum_unit (tenant_id, code, subject_code, grade, ord, title, made_by)"
                " values (%s, %s, 'NUM', 'G2', %s, %s, 'test')",
                (t, unit, ord_, f"Unit {unit}"),
            )
        for code, band, unit, ord_ in (
            ("LO-L-A", "G2", "U1", 1),
            ("LO-L-B", "G2", "U1", 2),
            ("LO-L-C", "G2", None, None),
            ("LO-L-D", "G2", "U2", 1),
            ("LO-L-X", "G3", "U2", 2),
        ):
            c.execute(
                "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal,"
                " source_text, unit_code, unit_ord) values (%s, %s, %s, 'Maths', 'NUM', 'Source heading', %s,"
                " 'Procedural', 'a line', %s, %s)",
                (t, code, band, f"objective {code}", unit, ord_),
            )
        _lesson(c, t, "LO-L-D", "U2")
        c.execute(
            "insert into framework (tenant_id, code, name, publisher, kind) values (%s, 'CAM', 'Cambridge', 'CUP', 'international')",
            (t,),
        )
        c.execute(
            "insert into framework_statement (tenant_id, framework_code, code, kind, text) values (%s, 'CAM', '2Ni.01', 'learning_objective', 'Add two numbers')",
            (t,),
        )
        c.execute(
            "insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation) values (%s, 'LO-L-B', 'CAM', '2Ni.01', 'meets')",
            (t,),
        )
        for name in ("counters", "Beads"):
            c.execute(
                "insert into material_item (tenant_id, code, name, unit, category) values (%s, %s, %s, 'each', 'tools')",
                (t, name.upper(), name),
            )
        # B's kind of question, three of its items, and what children got wrong on them
        c.execute(
            "insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by)"
            " values (%s, 'LS.K', 'LS.K.T', 'LO-L-B', 'checked', 'x')",
            (t,),
        )
        c.execute(
            "insert into topic (tenant_id, code, subject_code, name, ord) values (%s, 'LS', 'NUM', 'Adding', 1)",
            (t,),
        )
        c.execute(
            "insert into skill (tenant_id, code, rung_code, name, learning_objective, difficulty, grade, descriptor,"
            " topic_code, registry_codes) values (%s, 'LS.K', 'RLS', 'Kind', 'adds', '{}', 'G2', 'adds', 'LS', '{}')",
            (t,),
        )
        items = [
            _id(
                c,
                "insert into item (tenant_id, item_key, template, rung_code, skill_codes, signal, fmt, spec, responses,"
                " skill_set_code, difficulty) values (%s, %s, 'LS.K.T', 'RLS', '{NUM.OPS.01}', 'Procedural', 'bare_sum',"
                " %s, %s, 'LS.K', 'Easy') returning id",
                t,
                f"ls/{k}",
                json.dumps({"op": "+", "a": 2 + k, "b": 3}),
                json.dumps([{"rid": "a", "answer": 5 + k}]),
            )
            for k in range(3)
        ]
        for code, op in (("M_PLUS", "+"), ("M_OFF", "-"), ("M_SEEN", "-")):
            c.execute(
                "insert into misconception (tenant_id, code, op, name, description, repair_hint, detectable_by)"
                " values (%s, %s, %s, %s, 'does this', 'show that', 'working')",
                (t, code, op, f"mistake {code}"),
            )
        rows.a_registry_skill(c, t, "NUM.OPS.01")
        child = _id(c, "insert into child (tenant_id) values (%s) returning id", t)
        cap = _id(c, "insert into capture (tenant_id, path) values (%s, 'x') returning id", t)
        for item in items[:2]:
            r = _id(
                c,
                "insert into item_result (tenant_id, capture_id, item_id, rid, status, state) values (%s, %s, %s, 'a',"
                " 'wrong', 'confirmed') returning id",
                t,
                cap,
                item,
            )
            c.execute(
                "insert into evidence_event (tenant_id, child_id, skill_code, rung_code, correct, misconception_codes,"
                " channel, item_result_id, observed_at, confirmed_by) values (%s, %s, 'NUM.OPS.01', 'RLS', false,"
                " '{M_SEEN}', 'item', %s, now(), 'x')",
                (t, child, r),
            )
        yield {"c": c, "t": t}
        c.rollback()


def made(c, t):
    return {r["lo_code"]: r for r in c.execute("select * from lesson where tenant_id = %s", (t,))}


def gap(c, t, lo):
    r = c.execute(
        "select value from config where tenant_id = %s and key = %s", (t, f"curriculum.gap.lesson.{lo}")
    ).fetchone()
    return r and r["value"]


def test_the_facts_come_from_the_database_and_meet_the_contract(school):
    c, t = school["c"], school["t"]
    sk = lessons.skill()
    todo, waiting = lessons.plan(c, t, "G2", sk)
    assert [x.code for x in todo] == [
        "LO-L-A",
        "LO-L-B",
    ] and waiting == 1  # D is done, C has no unit, X is Grade 3
    for x in todo:
        jsonschema.validate(x.inputs, sk["contract"]["input"])
    a, b = (x.inputs for x in todo)
    assert a["objective"] == {"code": "LO-L-A", "text": "objective LO-L-A", "unit": "Source heading"}
    assert (a["before"], [o["code"] for o in a["after"]], a["cambridge"], a["question_kinds"], a["misconceptions"]) == (
        [], ["LO-L-B", "LO-L-C"], [], [], [],
    )  # fmt: skip
    assert [o["code"] for o in b["before"]] == ["LO-L-A"] and [o["code"] for o in b["after"]] == [
        "LO-L-C",
        "LO-L-D",
    ]
    assert b["cambridge"] == [{"code": "2Ni.01", "words": "Add two numbers", "match": "meets"}]
    (kind,) = b["question_kinds"]
    assert kind["template"] == "LS.K.T" and len(kind["examples"]) == 2
    # the mistake children made leads; one of the item's own operation follows with none; another operation's is left out
    assert [(m["code"], m["wrong_answers"]) for m in b["misconceptions"]] == [("M_SEEN", 2), ("M_PLUS", 0)]
    assert (
        b["catalogue"][:2] == ["Beads", "counters"]
        and "analogue clock" in b["catalogue"]
        and b["engage_kinds"]
        == [
            "game",
            "activity",
            "story",
            "real_task",
        ]
    )
    assert (b["minutes_min"], b["minutes_max"], b["book_pages"]) == (30, 45, [])


def test_a_lesson_that_passes_is_written_checked_and_satisfies_the_table(school):
    c, t = school["c"], school["t"]
    ask = asker(LO_L_A=[good("LO-L-A"), PASS], LO_L_B=[good("LO-L-B", ["LO-L-A"], "M_SEEN"), PASS])
    rep = lessons.make(c, t, "G2", ask)
    got = made(c, t)
    assert (rep.lessons, rep.checked, rep.refused, rep.waiting, rep.calls, rep.rupees) == (
        2,
        2,
        0,
        1,
        4,
        40.0,
    )
    b = got["LO-L-B"]
    assert (b["code"], b["unit_code"], b["ord"], b["status"]) == ("LO-L-B.L1", "U1", 2, "checked")
    assert b["made_by"].startswith("skill.lesson v") and b["checked_by"].startswith("skill.lesson.validate v")
    assert b["prior_knowledge"] == "LO-L-A" and b["misconception"] == "M_SEEN: writes 6 + 4 = 64"
    assert (
        b["response"] == "Show ten counters in a row"
        and b["materials"] == ["counters"]
        and b["minutes"] == 35
    )
    assert (
        b["as_made"]["lo_code"] == "LO-L-B" and b["as_made"]["worked_examples"][0]["expr"] == "6 + 4"
    )  # the whole output
    assert (
        "book_page" not in b["engage"]
        and "book_page" not in b["understand"]
        and "book_page" not in b["connect"]
    )  # empty: not kept
    assert all(r["signed_by"] is None and r["status"] == "checked" for lo, r in got.items() if lo != "LO-L-D")
    # the maker was given exactly the facts, and the checker is another call
    assert [p for _, p, _ in ask.asked] == [WRITER, CHECKER, WRITER, CHECKER]
    assert ask.asked[2][2]["inputs"]["objective"]["code"] == "LO-L-B"


def test_a_lesson_refused_after_its_retry_is_not_written_and_goes_on_the_gap_list(school):
    c, t = school["c"], school["t"]
    ask = asker(LO_L_A=[good("LO-L-A"), fail("engage opens the book"), good("LO-L-A"), fail("still the book")],
                LO_L_B=[good("LO-L-B"), PASS])  # fmt: skip
    rep = lessons.make(c, t, "G2", ask)
    assert set(made(c, t)) == {"LO-L-D", "LO-L-B"}
    assert (
        (rep.checked, rep.refused) == (1, 1)
        and "LO-L-A" in rep.faults[0]
        and "still the book" in rep.faults[0]
    )
    assert "still the book" in gap(c, t, "LO-L-A") and gap(c, t, "LO-L-B") is None
    assert (
        len([1 for a, p, _ in ask.asked if a == "LO-L-A" and p == WRITER]) == 2
    )  # the one retry, never a third
    assert "engage opens the book" in ask.asked[2][2]["failures"]


def test_the_ceiling_stops_the_run_before_a_lesson_could_pass_it(school):
    c, t = school["c"], school["t"]
    ask = asker(LO_L_A=[good("LO-L-A"), PASS])
    rep = lessons.make(
        c, t, "G2", ask, max_rupees=90
    )  # one lesson's worst is ₹80 (3 checker rounds, 13 Dec, + two code-only tries): the second could pass ₹90 (20 + 80)
    assert (rep.checked, rep.left, rep.rupees) == (1, 1, 20.0) and rep.stopped
    assert set(made(c, t)) == {"LO-L-D", "LO-L-A"}


def test_the_estimate_prices_every_call_and_makes_none(school):
    c, t = school["c"], school["t"]
    e = lessons.estimate(c, t, "G2")
    assert (e.lessons, e.waiting, e.calls, e.rupees, e.worst_rupees) == (2, 1, 4, 40.0, 160.0)
    assert set(made(c, t)) == {"LO-L-D"} and gap(c, t, "LO-L-A") is None
    assert lessons.estimate(c, t, "G2", lo="LO-L-B", limit=1).lessons == 1


def test_a_second_run_repeats_nothing_and_a_grade_out_of_scope_is_refused(school):
    c, t = school["c"], school["t"]
    lessons.make(c, t, "G2", asker(LO_L_A=[good("LO-L-A"), PASS], LO_L_B=[good("LO-L-B"), PASS]))
    again = asker()
    assert lessons.make(c, t, "G2", again).lessons == 0 and again.asked == []
    with pytest.raises(lessons.NotInScope):
        lessons.plan(c, t, "G9")


def test_a_run_reports_each_objective_as_done_so_a_stopped_run_keeps_its_lessons(school):
    c, t = school["c"], school["t"]
    seen: list[set[str]] = []
    lessons.make(
        c, t, "G2", asker(LO_L_A=[good("LO-L-A"), PASS], LO_L_B=[good("LO-L-B"), fail("x"), good("LO-L-B"), fail("y")]),
        done=lambda: seen.append(set(made(c, t))),
    )  # fmt: skip
    assert seen == [{"LO-L-D", "LO-L-A"}, {"LO-L-D", "LO-L-A"}] and gap(c, t, "LO-L-B")


def _signer(c, t, flag=True):
    campus = _id(
        c, "insert into campus (tenant_id, name) values (%s, %s) returning id", t, uuid.uuid4().hex[:8]
    )
    who = _id(c, "insert into staff (tenant_id, campus_id) values (%s, %s) returning id", t, campus)
    for key, value in ((lessons.FLAG_KEY, flag), ("curriculum.signer.NUM", str(who))):
        c.execute(
            "insert into config (tenant_id, key, value, description) values (%s, %s, %s, '')"
            " on conflict (tenant_id, key) do update set value = excluded.value",
            (t, key, json.dumps(value)),
        )
    return who


def test_under_the_exception_the_named_signer_alone_makes_checked_lessons_live_marked_pre_educator(school):
    c, t = school["c"], school["t"]
    who = _signer(c, t)
    assert lessons.sign_pre_educator(c, t, "G2", who) == 1
    d = made(c, t)["LO-L-D"]
    assert (d["status"], str(d["signed_by"]), d["countersigned_by"], d["pre_educator"]) == (
        "live",
        str(who),
        None,
        True,
    )
    assert lessons.sign_pre_educator(c, t, "G2", who) == 0  # nothing checked is left


def test_with_the_exception_off_or_by_anyone_else_nothing_goes_live(school):
    c, t = school["c"], school["t"]
    who = _signer(c, t, flag=False)
    with pytest.raises(lessons.NotAllowed):
        lessons.sign_pre_educator(c, t, "G2", who)
    _signer(c, t)  # the flag on, and a new named signer: `who` is no longer it
    with pytest.raises(lessons.NotAllowed):
        lessons.sign_pre_educator(c, t, "G2", who)
    assert made(c, t)["LO-L-D"]["status"] == "checked"


def test_the_database_refuses_a_live_lesson_with_neither_a_countersign_nor_the_pre_educator_mark(school):
    c, t = school["c"], school["t"]
    who = _signer(c, t)
    with pytest.raises(psycopg.errors.CheckViolation):
        c.execute("savepoint s")
        c.execute(
            "update lesson set status = 'live', signed_by = %s, signed_at = now() where tenant_id = %s",
            (who, t),
        )
    c.execute("rollback to savepoint s")


def test_the_blind_sample_shows_checked_lessons_whole_and_the_same_pick_twice(school):
    c, t = school["c"], school["t"]
    lessons.make(
        c, t, "G2", asker(LO_L_A=[good("LO-L-A"), PASS], LO_L_B=[good("LO-L-B", ["LO-L-A"], "M_SEEN"), PASS])
    )
    one = lessons.sample(c, t, "G2", 1)
    assert one == lessons.sample(c, t, "G2", 1) and one.count("\n## ") == 1
    both = lessons.sample(c, t, "G2", 30)
    assert (
        both.startswith("# G2 lessons: blind sample of 3")
        and "**Engage (" in both
        and "Show ten counters in a row" in both
    )
    assert lessons.sample(c, t, "G3", 30).startswith("# G3 lessons: blind sample of 0")


def test_an_unscored_prompt_writes_only_drafts_that_no_one_can_sign_live(school):
    c, t = school["c"], school["t"]
    who = _signer(c, t)
    c.execute(
        "insert into config (tenant_id, key, value, description) values (%s, %s, 'true', '')"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (t, lessons.DRAFTS_KEY),
    )
    assert lessons.drafting(c, {"active": False}, t) and not lessons.drafting(c, {"active": True}, t)
    rep = lessons.make(
        c, t, "G2", asker(LO_L_A=[good("LO-L-A"), PASS], LO_L_B=[good("LO-L-B", ["LO-L-A"], "M_SEEN"), PASS])
    )
    got = made(c, t)
    assert rep.checked == 2 and (got["LO-L-A"]["status"], got["LO-L-B"]["status"]) == ("draft", "draft")
    # the fixture's checked LO-L-D only: a draft is never signed
    assert lessons.sign_pre_educator(c, t, "G2", who) == 1
    assert {made(c, t)[lo]["status"] for lo in ("LO-L-A", "LO-L-B")} == {"draft"}
    assert "blind sample of 2" in lessons.sample(c, t, "G2", 30)


def test_the_signer_who_read_the_drafts_whole_makes_them_live_and_no_one_else_can(school):
    c, t = school["c"], school["t"]
    who = _signer(c, t)
    c.execute(
        "insert into config (tenant_id, key, value, description) values (%s, %s, 'true', '')"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (t, lessons.DRAFTS_KEY),
    )
    lessons.make(c, t, "G2", asker(LO_L_A=[good("LO-L-A"), PASS], LO_L_B=[good("LO-L-B"), PASS]))
    with pytest.raises(lessons.NotAllowed):
        lessons.sign_pre_educator(c, t, "G2", "00000000-0000-0000-0000-000000000000", read_drafts=True)
    assert (
        lessons.sign_pre_educator(c, t, "G2", who, read_drafts=True) == 3
    )  # two drafts and the fixture's LO-L-D
    got = made(c, t)
    assert {got[lo]["status"] for lo in ("LO-L-A", "LO-L-B", "LO-L-D")} == {"live"}
    assert all(got[lo]["pre_educator"] for lo in ("LO-L-A", "LO-L-B"))
