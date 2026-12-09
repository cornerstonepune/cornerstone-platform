"""ADR 0197 build step 1: a child's state per objective is the school's one state rule, applied to every answer the
objective's questions were given (migration 20270320090000). An answer counts under an objective only through its
question kind's live link (`evidence_objective`), whatever the question's own status; with no answer there is no state."""

import uuid

import pytest

from engine.core import db
from tests.rows import tenant
from tests.test_calibration import LEVEL, PRACTISING, SECURE, _a_child_at, _a_skill


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


def _objective(c, skill, status="live"):
    """An objective of the school's, and the skill set's 'cal' questions linked to it with `status`."""
    t = tenant(c)
    code = f"LO-OS-{uuid.uuid4().hex[:8].upper()}"
    c.execute(
        "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal)"
        " select %s, %s, 'G2', 'Maths', 'NUM', 'Numbers', 'subtracts with an exchange', 'Procedural'"
        " where exists (select 1 from subject where tenant_id = %s and code = 'NUM')",
        (t, code, t),
    )
    if not c.execute(
        "select 1 from learning_objective where tenant_id = %s and code = %s", (t, code)
    ).fetchone():
        c.execute("insert into subject (tenant_id, code, name) values (%s, 'NUM', 'Maths')", (t,))
        c.execute(
            "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal)"
            " values (%s, %s, 'G2', 'Maths', 'NUM', 'Numbers', 'subtracts with an exchange', 'Procedural')",
            (t, code),
        )
    camp = c.execute("select id from campus where tenant_id = %s limit 1", (t,)).fetchone()["id"]
    signer = c.execute(
        "insert into staff (tenant_id, campus_id) values (%s, %s) returning id", (t, camp)
    ).fetchone()["id"]
    signed = status in ("signed", "live")
    c.execute(
        "insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by, checked_by,"
        " signed_by, signed_at) values (%s, %s, 'cal', %s, %s, 'linker v1', %s, %s, %s)",
        (
            t,
            skill["code"],
            code,
            status,
            "checker v1" if signed else None,
            signer if signed else None,
            "2026-12-09" if signed else None,
        ),
    )
    return code


def _states(c, child):
    return c.execute("select * from graph_objective_states(%s)", (child,)).fetchall()


def _level_state(c, child, skill):
    return c.execute(
        "select state, n_events, n_correct from child_level_state where child_id = %s and skill_code = %s"
        " and difficulty = %s",
        (child, skill["code"], LEVEL),
    ).fetchone()


def test_an_objective_with_no_linked_answer_has_no_state_and_its_answers_are_not_yet_linked(c):
    skill = _a_skill(c)
    _objective(c, skill, status="draft")  # a link not yet live leads nowhere
    child = _a_child_at(c, f"OS-{uuid.uuid4().hex[:6]}", skill, LEVEL, SECURE)
    assert _states(c, child) == []
    linked = c.execute("select lo_code from evidence_objective where child_id = %s", (child,)).fetchall()
    assert len(linked) == 9 and all(r["lo_code"] is None for r in linked)


@pytest.mark.parametrize("papers", [SECURE, PRACTISING], ids=["secure", "practising"])
def test_the_same_answers_give_the_same_state_as_the_skill_sets_level(c, papers):
    skill = _a_skill(c)
    code = _objective(c, skill)
    child = _a_child_at(c, f"OS-{uuid.uuid4().hex[:6]}", skill, LEVEL, papers)
    (got,) = _states(c, child)
    want = _level_state(c, child, skill)
    assert (got["lo_code"], got["difficulty"]) == (code, LEVEL)
    assert (got["state"], got["n_events"], got["n_correct"]) == (
        want["state"],
        want["n_events"],
        want["n_correct"],
    )
    assert got["n_answers"] == sum(len(p) for p in papers)
    assert got["first_seen"] < got["last_seen"]


def test_every_answer_ever_is_counted_beyond_the_window_and_a_retired_question_still_counts(c):
    skill = _a_skill(c)
    _objective(c, skill)
    child = _a_child_at(c, f"OS-{uuid.uuid4().hex[:6]}", skill, LEVEL, [["right"] * 3] * 4)  # 12 answers
    c.execute(
        "update item set status = 'retired' where id in (select r.item_id from item_result r"
        " join evidence_event e on e.item_result_id = r.id where e.child_id = %s)",
        (child,),
    )
    (got,) = _states(c, child)
    window = int(
        c.execute(
            "select coalesce(max(value::numeric), 10) as w from config where key = 'state.window_answers'"
            " and tenant_id = %s",
            (tenant(c),),
        ).fetchone()["w"]
    )
    assert got["n_answers"] == 12 and got["n_events"] == min(12, window)


def test_the_levels_page_window_carries_no_objective(c):
    skill = _a_skill(c)
    _objective(c, skill)
    child = _a_child_at(c, f"OS-{uuid.uuid4().hex[:6]}", skill, LEVEL, SECURE)
    scopes = {r["scope"] for r in c.execute("select scope from graph_level_window(%s)", (child,)).fetchall()}
    assert scopes == {"skill", "set"}
