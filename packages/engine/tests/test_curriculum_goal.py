"""`engine curriculum goal`: each sentence of slice curriculum-maths, read from a database (engine/curriculum/goal.py,
ADR 0195). A school made for the test with one Grade 1 maths objective, its unit, one kind of question and one child's
answer; rolled back. A check fails on an empty school: an empty live database never passes for done."""

import json
import os
import uuid

import pytest
from typer.testing import CliRunner

from engine.core import db
from engine.curriculum import goal
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

LEVELS = ("Easy", "Medium", "Hard", "Advance")


def _id(c, sql, *args):
    return c.execute(sql, args).fetchone()["id"]


def _copy(c, t, table, where, *args):
    """The seeded school's rows of `table` matching `where`, copied to the test's school (a new id, the test's tenant)."""
    c.execute(
        f"insert into {table} select (jsonb_populate_record(null::{table}, to_jsonb(x)"
        f" || jsonb_build_object('id', gen_random_uuid(), 'tenant_id', %s::uuid))).* from {table} x"
        f" where tenant_id = (select id from tenant where slug = 'cornerstone-pune') and {where} on conflict do nothing",
        (t, *args),
    )


def _staff(c, t):
    camp = _id(c, "select id from campus where tenant_id = %s limit 1", t)
    return _id(c, "insert into staff (tenant_id, campus_id) values (%s, %s) returning id", t, camp)


def _objective(c, t, code, title="counts objects to 20", statement=True):
    c.execute(
        "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source_text)"
        " values (%s, %s, 'G1', 'Maths', 'NUM', 'Numbers', %s, 'Procedural', 'Counts objects up to 20')",
        (t, code, title),
    )
    if statement:
        # one printed statement of a framework, copied from the seeded school (the framework and its line, as loaded)
        st = c.execute("select framework_code, code from framework_statement limit 1").fetchone()
        c.execute(
            "insert into framework (tenant_id, code, name, publisher, kind) select %s, code, name, publisher, kind"
            " from framework where code = %s limit 1 on conflict do nothing",
            (t, st["framework_code"]),
        )
        c.execute(
            "insert into framework_statement (tenant_id, framework_code, code, kind, text) select %s, framework_code, code,"
            " kind, 'a printed line' from framework_statement where framework_code = %s and code = %s limit 1"
            " on conflict do nothing",
            (t, st["framework_code"], st["code"]),
        )
        c.execute(
            "insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation)"
            " values (%s, %s, %s, %s, 'meets')",
            (t, code, st["framework_code"], st["code"]),
        )


def _items(c, t, skill_set, template, n, level="Easy"):
    for k in range(n):
        c.execute(
            "insert into item (tenant_id, item_key, template, rung_code, skill_codes, signal, fmt, spec, responses,"
            " skill_set_code, difficulty) values (%s, %s, %s, 'R24', '{NUM.OPS.02}', 'Procedural', 'column', %s, %s, %s, %s)",
            (
                t,
                f"goal/{uuid.uuid4().hex}",
                template,
                json.dumps({"op": "+", "a": 2, "b": 3}),
                json.dumps([{"rid": "a", "answer": 5}]),
                skill_set,
                level,
            ),
        )


def _answer(c, t, template):
    """One child's confirmed answer to a question of `template`: the paper, the answer and its mark (evidence)."""
    item = _id(c, "select id from item where tenant_id = %s and template = %s limit 1", t, template)
    child = _id(c, "insert into child (tenant_id, band) values (%s, 'G1') returning id", t)
    cap = _id(
        c,
        "insert into capture (tenant_id, path, pages, status) values (%s, 'goal.pdf', 1, 'processed') returning id",
        t,
    )
    res = _id(
        c,
        "insert into item_result (tenant_id, capture_id, item_id, rid, status, state, confirmed_by, confirmed_at)"
        " values (%s, %s, %s, 'a', 'correct', 'confirmed', 'tester@example.org', now()) returning id",
        t,
        cap,
        item,
    )
    c.execute(
        "insert into evidence_event (tenant_id, child_id, skill_code, rung_code, correct, channel, item_result_id,"
        " observed_at, confirmed_by, kind, seen_by, place, source) values (%s, %s, 'NUM.OPS.02', 'R24', true, 'item',"
        " %s, now(), 'tester@example.org', 'written', 'paper', 'class', 'paper')",
        (t, child, res),
    )


def _unit(c, t, code, signer, status="live"):
    c.execute(
        "insert into curriculum_unit (tenant_id, code, subject_code, grade, ord, title, big_idea, made_by, checked_by,"
        " signed_by, signed_at, status) values (%s, %s, 'NUM', 'G1', 1, 'Numbers to 20', 'a number is a count',"
        " 'unit-order v1', 'unit-check v1', %s, now(), %s)",
        (t, code, signer, status),
    )


def _link(c, t, skill_set, template, lo, signer, status="live"):
    c.execute(
        "insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by, checked_by,"
        " signed_by, signed_at) values (%s, %s, %s, %s, %s, 'code', 'question-objective-check v1', %s, now())",
        (t, skill_set, template, lo, status, signer),
    )


@pytest.fixture
def school(monkeypatch):
    """One Grade 1 maths objective in a live unit, with an NCF statement and a source; 5 questions of one kind at each
    level, linked live; one child's confirmed answer."""
    with db.connect() as c:
        slug = f"cg-{uuid.uuid4().hex[:8]}"
        t = _id(c, "insert into tenant (slug, name) values (%s, 'Goal check') returning id", slug)
        monkeypatch.setenv("TENANT_SLUG", slug)
        signer = _staff(c, t)
        c.execute(
            "insert into config (tenant_id, key, value, description) select %s, key, value, description from config"
            " where key = 'curriculum.scope' and tenant_id = (select id from tenant where slug = 'cornerstone-pune')"
            " on conflict do nothing",  # a new school copies the oldest school's settings (school_settings_on_new_school)
            (t,),
        )
        c.execute(
            "insert into subject (tenant_id, code, name) select %s, code, name from subject where code = 'NUM' limit 1",
            (t,),
        )
        c.execute(
            "insert into topic (tenant_id, code, subject_code, name, ord) values (%s, 'GOAL', 'NUM', 'Adding', 1)",
            (t,),
        )
        c.execute(
            "insert into skill (tenant_id, code, rung_code, name, learning_objective, difficulty, grade, descriptor,"
            " topic_code) values (%s, 'GOAL.ADD', 'R24', 'Add within 10', 'adds within 10', '{}', 'G1', 'adds', 'GOAL')",
            (t,),
        )
        rows.a_registry_skill(c, t, "NUM.OPS.02")
        _objective(c, t, "LO-G1-T1")
        _unit(c, t, "U-G1-NUM-1", signer)
        c.execute(
            "update learning_objective set unit_code = 'U-G1-NUM-1', unit_ord = 1 where tenant_id = %s", (t,)
        )
        c.execute(
            "insert into learning_objective_skill (tenant_id, lo_code, skill_code) values (%s, 'LO-G1-T1', %s)",
            (t, rows.a_registry_skill(c, t, "NUM.CNT.01")),
        )
        c.execute(
            "insert into config (tenant_id, key, value, description) values (%s, 'curriculum.signer.NUM', %s, 'a test')"
            " on conflict (tenant_id, key) do update set value = excluded.value",
            (t, json.dumps(str(signer))),
        )
        for level in LEVELS:
            _items(c, t, "SS-G1-ADD", "add-within-10", 5, level)
        _link(c, t, "SS-G1-ADD", "add-within-10", "LO-G1-T1", signer)
        _answer(c, t, "add-within-10")
        yield {"c": c, "t": t, "signer": signer}
        c.rollback()


@pytest.fixture
def empty(monkeypatch):
    with db.connect() as c:
        slug = f"cg-{uuid.uuid4().hex[:8]}"
        t = _id(c, "insert into tenant (slug, name) values (%s, 'Empty') returning id", slug)
        monkeypatch.setenv("TENANT_SLUG", slug)
        yield {"c": c, "t": t}
        c.rollback()


def test_every_name_is_a_scoreboard_line_and_has_a_check():
    lines = json.load(open(os.path.join(os.path.dirname(__file__), "..", "..", "..", "scoreboard.json")))[
        "lines"
    ]
    mine = [x["check"].split()[3] for x in lines if x["slice"] == "curriculum-maths"]
    assert tuple(mine) == goal.NAMES
    assert set(goal.CHECKS) == set(goal.NAMES)


@pytest.mark.parametrize(
    "name",
    [
        "a1-question-objective",
        "a5-maker-checker-signer",
        "a7-one-home",
        "d1-answers-shown",
        "d5-questions-per-level",
        "a2-lesson-arc",
    ],
)
def test_an_empty_school_never_passes(empty, name):
    ok, line = goal.run(empty["c"], name)
    assert not ok and line.startswith(f"FAIL {name}: ")


def test_a_school_whose_questions_answers_and_units_are_whole_passes(school):
    c = school["c"]
    for name in (
        "a1-question-objective",
        "a5-maker-checker-signer",
        "a7-one-home",
        "d1-answers-shown",
        "d5-questions-per-level",
    ):
        ok, line = goal.run(c, name)
        assert ok, line
        assert line.startswith(f"PASS {name}: ")


def test_a_question_whose_kind_has_no_live_link_is_a_loose_end(school):
    c, t = school["c"], school["t"]
    _items(c, t, "SS-G1-SUB", "take-away-within-10", 1)
    _answer(c, t, "take-away-within-10")
    ok, line = goal.run(c, "a1-question-objective")
    assert not ok and "1" in line
    ok, line = goal.run(c, "d1-answers-shown")
    assert not ok


def test_a_link_still_being_checked_does_not_count(school):
    c, t = school["c"], school["t"]
    c.execute("update question_objective set status = 'checked' where tenant_id = %s", (t,))
    assert not goal.run(c, "a1-question-objective")[0]
    assert not goal.run(c, "d1-answers-shown")[0]


def test_an_objective_with_no_competency_and_no_reason_is_a_loose_end(school):
    c, t = school["c"], school["t"]
    c.execute("delete from objective_statement where tenant_id = %s", (t,))
    assert not goal.run(c, "a1-question-objective")[0]
    c.execute(
        "insert into config (tenant_id, key, value, description) values (%s, 'curriculum.no_competency.LO-G1-T1',"
        " '\"counting is below the NCF stage\"', 'a test')",
        (t,),
    )
    assert goal.run(c, "a1-question-objective")[0]


def test_an_objective_under_two_skills_or_in_no_unit_has_not_one_home(school):
    c, t = school["c"], school["t"]
    c.execute(
        "insert into learning_objective_skill (tenant_id, lo_code, skill_code) values (%s, 'LO-G1-T1', %s)",
        (t, rows.a_registry_skill(c, t, "NUM.CNT.03")),
    )
    ok, line = goal.run(c, "a7-one-home")
    assert not ok, line
    c.execute("delete from learning_objective_skill where tenant_id = %s and skill_code = 'NUM.CNT.03'", (t,))
    _objective(c, t, "LO-G1-T2", "adds two numbers within 10")
    assert not goal.run(c, "a7-one-home")[0]


def test_an_objective_short_of_questions_at_a_level_passes_only_on_the_gap_list(school):
    c, t = school["c"], school["t"]
    c.execute(
        # an Advance question no answer was given to: one that was answered is kept by item_result (the shard's
        # earlier tests leave answers), and deleting it is refused
        "delete from item where tenant_id = %s and difficulty = 'Advance' and item_key in (select i.item_key"
        " from item i where i.tenant_id = %s and i.difficulty = 'Advance' and not exists (select 1 from item_result r"
        " join item j on j.id = r.item_id where j.item_key = i.item_key) limit 1)",
        (t, t),
    )
    ok, line = goal.run(c, "d5-questions-per-level")
    assert not ok, line
    c.execute(
        "insert into config (tenant_id, key, value, description) values (%s, 'curriculum.gap.LO-G1-T1',"
        " '\"Advance: 4 questions\"', 'a test')",
        (t,),
    )
    assert goal.run(c, "d5-questions-per-level")[0]


def test_a_live_lesson_in_its_arc_passes(school):
    c, t = school["c"], school["t"]
    part = {"steps": [{"say": "a step"}]}
    c.execute(
        "insert into lesson (tenant_id, code, unit_code, lo_code, ord, title, outcome, engage_kind, engage, understand,"
        " connect, minutes, as_made, status, made_by, checked_by, signed_by, signed_at, countersigned_by,"
        " countersigned_at) values (%s, 'L-1', 'U-G1-NUM-1', 'LO-G1-T1', 1, 'Count the beads', 'counts to 20', 'game',"
        " %s, %s, %s, 35, '{}', 'live', 'lesson-write v1', 'lesson-check v1', %s, now(), %s, now())",
        (
            t,
            json.dumps({**part, "minutes": 4}),
            json.dumps(part),
            json.dumps(part),
            _staff(c, t),
            school["signer"],
        ),
    )
    ok, line = goal.run(c, "a2-lesson-arc")
    assert ok, line


def test_a_line_that_needs_a_person_or_a_step_not_built_fails_and_says_what_is_missing(school):
    ok, line = goal.run(school["c"], "b1-blind-sample")
    assert not ok and "not measured yet" in line


def test_the_command_refuses_an_unknown_goal():
    from engine.cli import app

    out = CliRunner().invoke(app, ["curriculum", "goal", "z9-nothing"])
    assert out.exit_code == 2


def test_a_row_signed_by_anyone_but_the_named_signer_is_not_signed(school):
    c, t = school["c"], school["t"]
    c.execute("delete from config where tenant_id = %s and key = 'curriculum.signer.NUM'", (t,))
    ok, line = goal.run(c, "a5-maker-checker-signer")
    assert not ok, line
    other = _staff(c, t)
    c.execute(
        "insert into config (tenant_id, key, value, description) values (%s, 'curriculum.signer.NUM', %s, 'a test')",
        (t, json.dumps(str(other))),
    )
    assert not goal.run(c, "a5-maker-checker-signer")[0]


def test_a_corrected_answer_counts_once(school):
    c, t = school["c"], school["t"]
    ok, before = goal.run(c, "d1-answers-shown")
    assert ok, before
    c.execute(
        "insert into evidence_event (tenant_id, child_id, skill_code, rung_code, correct, channel, item_result_id,"
        " observed_at, confirmed_by, kind, seen_by, place, source) select tenant_id, child_id, skill_code, rung_code,"
        " false, channel, item_result_id, observed_at, confirmed_by, kind, seen_by, place, source from evidence_event"
        " where tenant_id = %s",
        (t,),
    )
    ok, after = goal.run(c, "d1-answers-shown")
    assert ok and after == before, (before, after)


def test_a_retired_objective_is_no_home_for_a_question(school):
    c, t = school["c"], school["t"]
    c.execute("update learning_objective set retired = true where tenant_id = %s", (t,))
    assert not goal.run(c, "a1-question-objective")[0]


def _lesson(c, t, status, signed_by, countersigned_by=None):
    part = {"steps": [{"say": "a step"}]}
    c.execute(
        "insert into lesson (tenant_id, code, unit_code, lo_code, ord, title, outcome, engage_kind, engage, understand,"
        " connect, minutes, as_made, status, made_by, checked_by, signed_by, signed_at, countersigned_by,"
        " countersigned_at) values (%s, 'L-A5', 'U-G1-NUM-1', 'LO-G1-T1', 1, 'Count the beads', 'counts to 20', 'game',"
        " %s, %s, %s, 35, '{}', %s, 'lesson-write v1', 'lesson-check v1', %s, now(), %s, case when %s::uuid is null"
        " then null else now() end)",
        (
            t,
            json.dumps({**part, "minutes": 4}),
            json.dumps(part),
            json.dumps(part),
            status,
            signed_by,
            countersigned_by,
            countersigned_by,
        ),
    )


def test_a_lesson_signed_by_an_educator_and_waiting_for_the_countersignature_keeps_a5_passing(school):
    c, t = school["c"], school["t"]
    _lesson(c, t, "signed", _staff(c, t))
    ok, line = goal.run(c, "a5-maker-checker-signer")
    assert ok, line


def test_a_live_lesson_countersigned_by_someone_else_fails_a5(school):
    c, t = school["c"], school["t"]
    _lesson(c, t, "live", _staff(c, t), _staff(c, t))
    assert not goal.run(c, "a5-maker-checker-signer")[0]


def test_a_unit_of_another_subject_signed_by_someone_else_does_not_touch_a5(school):
    c, t = school["c"], school["t"]
    c.execute("insert into subject (tenant_id, code, name) values (%s, 'ENG', 'English')", (t,))
    c.execute(
        "insert into curriculum_unit (tenant_id, code, subject_code, grade, ord, title, big_idea, made_by, checked_by,"
        " signed_by, signed_at, status) values (%s, 'U-G1-ENG-1', 'ENG', 'G1', 1, 'Words', 'a word is a sound',"
        " 'unit-order v1', 'unit-check v1', %s, now(), 'live')",
        (t, _staff(c, t)),
    )
    ok, line = goal.run(c, "a5-maker-checker-signer")
    assert ok, line


def test_d5_prints_the_configured_questions_per_level(school):
    c, t = school["c"], school["t"]
    c.execute(
        "update config set value = '7' where tenant_id = %s and key = 'curriculum.questions_per_level'", (t,)
    )
    assert "7 or more" in goal.run(c, "d5-questions-per-level")[1]


def test_a5_fails_when_no_signer_is_named_even_for_a_lone_signed_lesson(school):
    c, t = school["c"], school["t"]
    c.execute("delete from config where tenant_id = %s and key = 'curriculum.signer.NUM'", (t,))
    c.execute("update curriculum_unit set status = 'draft' where tenant_id = %s", (t,))
    c.execute("update question_objective set status = 'draft' where tenant_id = %s", (t,))
    _lesson(c, t, "signed", _staff(c, t))
    ok, line = goal.run(c, "a5-maker-checker-signer")
    assert not ok, line
    assert "no signer named" in line


def test_a_live_lesson_on_a_retired_objective_is_still_counted_by_a5(school):
    c, t = school["c"], school["t"]
    _lesson(c, t, "live", _staff(c, t), _staff(c, t))  # countersigned by someone other than the named signer
    c.execute("update learning_objective set retired = true where tenant_id = %s", (t,))
    ok, line = goal.run(c, "a5-maker-checker-signer")
    assert not ok, line
