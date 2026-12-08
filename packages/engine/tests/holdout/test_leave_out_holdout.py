"""Hidden tests for a question left out of an assessment's marks (ADR 0168, ticket 1183): what is refused writes nothing,
the answers and their evidence are never edited, and the word stays within its own assessment."""

# ruff: noqa: F811  (the fixtures are test_leave_out's, imported by name)

import uuid

import pytest

from engine.w3_read import leave_out
from tests import rows
from tests.test_leave_out import (  # noqa: F401
    STEP_SKILL,
    a_paper,
    an_item,
    conn,
    educator,
    lattice_answers,
    leave_steps_out,
    placed,
    read,
    state,
    worksheet,
)

WORDS = "The format confused the children"


def everything(conn, w):
    """What a refused word must leave as it was: the history log's rows, and each child's graph."""
    return (
        conn.execute("select count(*) as n from change_log").fetchone()["n"],
        [state(conn, c, STEP_SKILL) for c in w["children"]],
    )


def refused(conn, w, **asked):
    a = w["answers"][0]
    call = {"key": w["key"], "answer": str(a[(w["lattice"], "s1")]), "also": ["s2"], "why": "format",
            "words": WORDS} | asked  # fmt: skip
    before = everything(conn, w)
    with pytest.raises(ValueError):
        leave_out.leave_out(
            conn, call["key"], call["answer"], call["also"], call["why"], call["words"], call["by"]
        )
    assert everything(conn, w) == before, "a refused word wrote something"


def test_the_questions_answer_is_never_a_sister(conn, worksheet, educator):
    refused(conn, worksheet, also=["s2", "ans"], by=educator[1])


def test_a_box_of_another_item_or_no_box_at_all_is_refused(conn, worksheet, educator):
    refused(conn, worksheet, also=["a"], by=educator[1])  # question 6's only box
    refused(conn, worksheet, also=["s9"], by=educator[1])


def test_a_key_that_is_not_the_papers_is_refused(conn, worksheet, educator):
    w = worksheet
    other = w["key"].replace("practice~", "assessment~", 1)
    assert other != w["key"]
    refused(conn, w, key=other, by=educator[1])


def test_blank_or_too_long_words_are_refused(conn, worksheet, educator):
    refused(conn, worksheet, words="   ", by=educator[1])
    refused(conn, worksheet, words="", by=educator[1])
    refused(conn, worksheet, words="x" * 201, by=educator[1])


def test_a_why_that_is_not_one_of_the_four_is_refused(conn, worksheet, educator):
    refused(conn, worksheet, why="lazy", by=educator[1])


def test_an_unknown_person_is_refused(conn, worksheet):
    refused(conn, worksheet, by=f"nobody-{uuid.uuid4().hex[:8]}@school.invalid")
    refused(conn, worksheet, by="   ")


def test_an_unknown_answer_is_refused(conn, worksheet, educator):
    refused(conn, worksheet, answer=str(uuid.uuid4()), by=educator[1])


def test_a_question_with_no_number_on_the_page_cannot_be_left_out(conn, worksheet, educator):
    """An old library read: the item's key holds no number and the reading no slot (`result_slot` is '')."""
    w = worksheet
    old = an_item(conn, w["tenant"], f"old-{uuid.uuid4().hex}", "LATTICE", ["s1", "s2"])
    child = rows.a_child_in(conn, w["section"], "G2", "9", w["tenant"])
    _, a = read(conn, w["tenant"], a_paper(conn, w["tenant"], w["template"], child, w["section"], "practice"),
                [(old, "s1", None, "blank", STEP_SKILL)])  # fmt: skip
    refused(conn, w, answer=str(a[(old, "s1")]), also=[], by=educator[1])


def test_put_back_refuses_a_key_that_is_not_the_papers_and_an_unknown_person(conn, worksheet, educator):
    w = worksheet
    leave_steps_out(conn, w, educator[1])
    answer = str(w["answers"][0][(w["lattice"], "s1")])
    before = everything(conn, w)
    with pytest.raises(ValueError):
        leave_out.put_back(conn, w["key"].replace("practice~", "assessment~", 1), answer, educator[1])
    with pytest.raises(ValueError):
        leave_out.put_back(conn, w["key"], answer, f"nobody-{uuid.uuid4().hex[:8]}@school.invalid")
    assert everything(conn, w) == before


def test_the_answers_and_their_evidence_are_never_edited(conn, worksheet, educator):
    """Rule 4: leaving out and putting back write only history-log rows (and the rebuilt graph)."""
    w = worksheet
    ids = [r for a in w["answers"] for r in a.values()]

    def kept():
        return (
            conn.execute(
                "select id, status, state, raw_read, updated_at from item_result where id = any(%s) order by id",
                (ids,),
            ).fetchall(),
            conn.execute(
                "select id, correct, confirmed_by, created_at, updated_at from evidence_event"
                " where item_result_id = any(%s) order by id",
                (ids,),
            ).fetchall(),
        )

    before = kept()
    leave_steps_out(conn, w, educator[1])
    leave_out.put_back(conn, w["key"], str(w["answers"][0][(w["lattice"], "s1")]), educator[1])
    assert kept() == before


def test_left_out_put_back_and_left_out_again_stands_as_left_out(conn, worksheet, educator):
    """The newest word on a question stands; every word stays."""
    w = worksheet
    s1 = str(w["answers"][0][(w["lattice"], "s1")])
    leave_out.leave_out(conn, w["key"], s1, [], "format", WORDS, educator[1])
    leave_out.put_back(conn, w["key"], s1, educator[1])
    got = leave_out.leave_out(conn, w["key"], s1, [], "printing", "A printing mistake", educator[1])
    assert got["left_out"] == ["5a"]
    assert all(not placed(conn, a[(w["lattice"], "s1")]) for a in w["answers"])
    ops = conn.execute(
        "select op from change_log where table_name = 'assessment' and row_id = %s order by at, id",
        (w["key"],),
    ).fetchall()
    assert [o["op"] for o in ops] == ["leave_out", "put_back", "leave_out"]


def test_the_word_stays_within_its_own_assessment(conn, worksheet, educator):
    """The same worksheet given to the same class another week is another assessment: its answers still count, and
    its children are not counted among this assessment's."""
    w = worksheet
    child = rows.a_child_in(conn, w["section"], "G2", "8", w["tenant"])
    paper = a_paper(conn, w["tenant"], w["template"], child, w["section"], "practice")
    conn.execute("update sheet_instance set week = '2090-01-09' where id = %s", (paper,))
    _, a = read(conn, w["tenant"], paper, lattice_answers(w["lattice"], w["six"]))

    got = leave_steps_out(conn, w, educator[1])

    assert got["children"] == 3
    assert all(placed(conn, a[(w["lattice"], r)]) for r in ("s1", "s2", "s3", "s4", "ans"))
