"""A question carries its own objective (ADR 0224): its numbers and words pick the case, config names the objective, and
a signed live tag beats its kind's link in every reader."""

import json
import os
import uuid

import psycopg
import pytest

from engine.core import db
from engine.curriculum import retag
from tests import link_rows

RULES = [
    ["expanded form|value of the digit", "pv", True],
    ["compare using", "cmp", True],
    ["^round", "round", True],
    ["\\b(odd|even)\\b", "odd_even", False],
]


def q(spec=None, template="T", words="", lo=None, n=1):
    return retag.Question(str(uuid.uuid4()), spec or {}, template, words, lo, n)


@pytest.mark.parametrize(
    ("spec", "template", "case"),
    [
        ({"a": 4, "b": 5, "op": "+"}, "T", "add_facts"),
        ({"a": 38, "b": 10, "op": "+"}, "T", "add_10"),
        ({"a": 38, "b": 5, "op": "+", "layout": "horizontal"}, "T", "add_2d1d_row"),
        ({"a": 38, "b": 5, "op": "+", "layout": "column"}, "T", "add_2d1d_column"),
        ({"a": 38, "b": 45, "op": "+"}, "T", "add_2d2d"),
        ({"a": 380, "b": 45, "op": "+"}, "T", "add_3d_small"),
        ({"a": 380, "b": 451, "op": "+"}, "T", "add_3d3d"),
        ({"a": 3800, "b": 451, "op": "+"}, "T", "add_4d"),
        ({"a": 15, "b": 7, "op": "-"}, "T", "sub_facts"),
        ({"a": 62, "b": 27, "op": "−"}, "T", "sub_2d"),
        ({"a": 620, "b": 27, "op": "-"}, "T", "sub_3d_small"),
        ({"a": 620, "b": 275, "op": "-"}, "T", "sub_3d3d"),
        ({"a": 62, "b": 27, "op": "-"}, "ADD.MISSING.NUM", "missing"),
        ({"a": 12, "b": 7, "op": "+"}, "WP1", "word_20"),
        ({"a": 120, "b": 7, "op": "+"}, "WP1", "word"),
    ],
)
def test_a_sum_is_read_by_its_operation_digits_and_layout(spec, template, case):
    assert retag.case_of(q(spec, template), RULES)[0] == case


def test_an_old_paper_question_is_read_by_its_words_and_the_size_of_its_numbers():
    assert retag.case_of(q(words="Write 236 in expanded form:"), RULES)[0] == "pv_3"
    assert retag.case_of(q(words="What is the value of the digit 7 in 47,802?"), RULES)[0] == "pv_5"
    assert retag.case_of(q(words="Compare using >, <, or =: 456 ___ 465"), RULES)[0] == "cmp_3"
    assert retag.case_of(q(words="Round 4,563 to the nearest 100:"), RULES)[0] == "round_4"
    assert retag.case_of(q(words="odd + odd = odd"), RULES)[0] == "odd_even"
    assert retag.case_of(q(words="62 - ___ = 26"), RULES)[0] == "missing"
    assert retag.case_of(q(words="Work it out."), RULES) == (None, "")


def test_only_a_question_whose_objective_changes_moves():
    cfg = {"text_rules": RULES, "objectives": {"add_2d2d": "LO-A", "pv_3": "LO-B"}}
    qs = [
        q({"a": 38, "b": 45, "op": "+"}, lo="LO-A", n=5),  # already right
        q({"a": 38, "b": 45, "op": "+"}, lo="LO-Z", n=3),
        q(words="Write 236 in expanded form:", lo="LO-Z", n=2),
        q(words="Work it out.", lo="LO-Z", n=7),  # no rule reads it: keeps its kind's link
    ]
    ms = retag.moves(qs, cfg)
    assert [(m.lo_new, m.answers) for m in ms] == [("LO-A", 3), ("LO-B", 2)]
    assert retag.reach(qs, ms) == {"LO-A": 8, "LO-B": 2, "LO-Z": 7}


@pytest.fixture
def world():
    if not os.getenv("DATABASE_URL"):
        pytest.skip("needs DATABASE_URL (see .env.example)")
    with db.connect() as c:
        t = c.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
        rung = c.execute(
            "select rung_code as code from skill where tenant_id = %s and rung_code is not null limit 1", (t,)
        ).fetchone()
        if not rung:
            pytest.skip("needs a rung")
        staff = {"id": link_rows.staff(c, t, f"signer-{uuid.uuid4().hex[:6]}@school.invalid")}
        tag = uuid.uuid4().hex[:6].upper()
        band = f"Z{tag[:3]}"
        c.execute(
            "insert into grade (tenant_id, code, name, ord) values (%s, %s, 'Placeholder grade', 900)",
            (t, band),
        )
        lo = f"LO-{tag}-1"
        c.execute(
            "insert into learning_objective (tenant_id, code, band, subject, unit, title, signal)"
            " values (%s, %s, %s, 'Maths', 'Number', 'Adds', 'Foundational')",
            (t, lo, band),
        )
        item = c.execute(
            "insert into item (tenant_id, item_key, template, rung_code, skill_codes, signal, fmt, spec, responses)"
            " values (%s, %s, %s, %s, '{}', 'Procedural', 'bare_sum', %s, '[]') returning id",
            (t, f"retag/{tag}", f"NO.KIND.{tag}", rung["code"], json.dumps({"a": 38, "b": 45, "op": "+"})),
        ).fetchone()["id"]
        yield c, t, staff["id"], lo, str(item)
        c.rollback()


def test_a_signed_live_tag_gives_a_question_its_objective_and_retiring_it_takes_it_back(world):
    c, t, staff, lo, item = world
    on = "select lo_code from item_objective where item_id = %s"
    assert c.execute(on, (item,)).fetchone() is None, "no kind link and no tag: no objective"
    run = retag.apply(
        c, t, [retag.Move(item, None, lo, "add_2d2d: the sum's numbers", 4)], staff, "tester@example.com"
    )
    assert c.execute(on, (item,)).fetchone()["lo_code"] == lo
    assert c.execute("select flow from flow_run where id = %s", (run,)).fetchone()["flow"] == retag.FLOW
    assert retag.revert(c, t, uuid.UUID(run)) == 1
    assert c.execute(on, (item,)).fetchone() is None


def test_a_tag_is_never_live_unsigned(world):
    c, t, _, lo, item = world
    run = c.execute(
        "insert into flow_run (tenant_id, flow, trigger, status) values (%s, 'x', 'cli', 'ok') returning id",
        (t,),
    ).fetchone()["id"]
    with pytest.raises(psycopg.errors.CheckViolation):
        c.execute(
            "insert into item_objective_tag (tenant_id, item_id, lo_code, rule, status, run_id, made_by)"
            " values (%s, %s, %s, 'r', 'live', %s, 'code')",
            (t, item, lo, run),
        )
