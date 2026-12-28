"""A question left out of an assessment's marks (ADR 0168, drawing S22 R9a/R9b; ticket 1183).

Nimish, 7 Dec 2026: the lattice boxes 5a-5d were left blank by most children because the format confused them, while the
final product 5e was right; an educator leaves those boxes out of the marks, once, for every child's paper of the
assessment. The engine writes the word to the one history log (`change_log`, table `assessment`) and, in the same
transaction, rebuilds `child_skill_state` for every child of the assessment. The answers and their evidence stay as
written (rule 4); `evidence_placed` (migration 20270306090000) and the engine's own counters leave them out.

Every row is made here, inside the test's own transaction, and rolled back.
"""

import json
import os
import uuid

import pytest

from engine.core import db
from engine.w3_read import copy_scores, leave_out
from tests import rows

WEEK = "2090-01-02"  # a Monday, as `rows.ROWS_WEEK`
LATTICE = ["s1", "s2", "s3", "s4", "ans"]  # as the Check page names them: 5a, 5b, 5c, 5d, 5e
STEP_SKILL, OTHER_SKILL = "NUM.OPS.02", "NUM.OPS.01"  # the lattice's evidence, and question 6's


@pytest.fixture
def conn():
    if not os.getenv("DATABASE_URL"):
        pytest.skip("needs the local copy (bin/testdb)")
    with db.connect(db.dsn()) as c:
        yield c
        c.rollback()


@pytest.fixture
def educator(conn):
    """A member of staff, as the website names them to the engine: (their id, their email)."""
    return rows.a_member_of_staff(conn)


def an_item(conn, tenant, key, template, rids):
    return conn.execute(
        "insert into item (tenant_id, item_key, template, rung_code, skill_codes, signal, fmt, spec, responses)"
        " values (%s, %s, %s, 'R24', '{NUM.OPS.02}', 'Procedural', 'column', '{}', %s) returning id",
        (tenant, key, template, json.dumps([{"rid": r, "answer": "1"} for r in rids])),
    ).fetchone()["id"]


def a_paper(conn, tenant, template, child, section, kind):
    return conn.execute(
        "insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, print_status, week, section, kind)"
        " values (%s, %s, %s, %s, 'returned', %s, %s, %s) returning id",
        (tenant, "CS" + uuid.uuid4().hex.upper(), template, child, WEEK, section, kind),
    ).fetchone()["id"]


def read(conn, tenant, paper, answers):
    """One scan of `paper`, signed off: each of `answers` = (item, rid, slot or None, status, skill) an answer with its
    one piece of evidence, as sign-off writes it. → (capture, {(item, rid): item_result id})."""
    cap = conn.execute(
        "insert into capture (tenant_id, path, pages, sheet_instance_id, status) values (%s, 'p.pdf', 1, %s,"
        " 'processed') returning id",
        (tenant, paper),
    ).fetchone()["id"]
    child = conn.execute("select child_id from sheet_instance where id = %s", (paper,)).fetchone()["child_id"]
    out = {}
    for item, rid, slot, status, skill in answers:
        raw = {"child_answer": "1" if status != "blank" else "", "why": ""} | ({"slot": slot} if slot else {})
        res = conn.execute(
            "insert into item_result (tenant_id, capture_id, item_id, rid, raw_read, status, state)"
            " values (%s, %s, %s, %s, %s, %s, 'confirmed') returning id",
            (tenant, cap, item, rid, json.dumps(raw), status),
        ).fetchone()["id"]
        conn.execute(
            "insert into evidence_event (tenant_id, child_id, skill_code, rung_code, correct, channel, item_result_id,"
            " observed_at, confirmed_by) values (%s, %s, %s, 'R24', %s, 'item', %s, now(), 'a test')",
            (tenant, child, skill, status == "correct", res),
        )
        out[(item, rid)] = res
    return cap, out


def lattice_answers(lattice, six):
    """A child's answers to the shared worksheet: 5a-5d blank, 5e right, 6 wrong."""
    return [(lattice, r, "5", "correct" if r == "ans" else "blank", STEP_SKILL) for r in LATTICE] + [
        (six, "a", "6", "wrong", OTHER_SKILL)
    ]


@pytest.fixture
def worksheet(conn):
    """A library worksheet the whole class shares (one `sheet_template`, one item per question): question 5 a lattice
    (four step boxes and the answer), question 6 a sum. Three children's papers, read and signed off, their graph
    built. → dict: tenant, key, section, template, lattice, six, children, captures, answers (one dict per child)."""
    tenant = rows.tenant(conn)
    tag = uuid.uuid4().hex.upper()
    section = f"LO{tag[:6]}"
    lattice = an_item(conn, tenant, f"leave-out/{tag}-5", "LATTICE", LATTICE)
    six = an_item(conn, tenant, f"leave-out/{tag}-6", "rows", ["a"])
    template = conn.execute(
        "insert into sheet_template (tenant_id, band, source, code, item_ids) values (%s, 'G2', 'library', %s, %s)"
        " returning id",
        (tenant, f"LO-{tag[:8]}", [lattice, six]),
    ).fetchone()["id"]
    children, captures, answers = [], [], []
    for roll in ("1", "2", "3"):
        child = rows.a_child_in(conn, section, "G2", roll, tenant)
        cap, got = read(conn, tenant, a_paper(conn, tenant, template, child, section, "practice"),
                        lattice_answers(lattice, six))  # fmt: skip
        conn.execute("select rebuild_child_skill_state(%s)", (child,))
        children.append(child)
        captures.append(cap)
        answers.append(got)
    first = conn.execute(
        "select assessment_key from paper_assessment where child_id = %s", (children[0],)
    ).fetchone()["assessment_key"]
    return {"tenant": tenant, "key": first, "section": section, "template": template, "lattice": lattice,
            "six": six, "children": children, "captures": captures, "answers": answers}  # fmt: skip


def state(conn, child, skill):
    """(n_events, n_correct) of a child's state on `skill`, or None when the child has none."""
    row = conn.execute(
        "select n_events, n_correct from child_skill_state where child_id = %s and skill_code = %s",
        (child, skill),
    ).fetchone()
    return row and (row["n_events"], row["n_correct"])


def placed(conn, result) -> bool:
    return bool(conn.execute("select 1 from evidence_placed where item_result_id = %s", (result,)).fetchone())


def words_kept(conn, key):
    """The rows of the history log about the assessment `key`'s questions, oldest first."""
    return conn.execute(
        "select op, after, reason, staff_id, origin from change_log where table_name = 'assessment' and row_id = %s"
        " and op in ('leave_out', 'put_back') order by at, id",
        (key,),
    ).fetchall()


def leave_steps_out(conn, w, by, child=0):
    """The educator's word on the worksheet's 5a, with 5b-5d kept ticked: the format confused the children."""
    a = w["answers"][child]
    return leave_out.leave_out(conn, w["key"], str(a[(w["lattice"], "s1")]), ["s2", "s3", "s4"], "format",
                               "The format confused the children", by)  # fmt: skip


def test_the_lattice_steps_left_out_leave_every_childs_evidence_and_state_and_the_answer_stays(
    conn, worksheet, educator
):
    w, (staff, email) = worksheet, educator
    assert all(state(conn, c, STEP_SKILL) == (5, 1) for c in w["children"]), (
        "the fixture: 4 blank steps, 1 right"
    )

    got = leave_steps_out(conn, w, email)

    assert got["key"] == w["key"] and sorted(got["left_out"]) == ["5a", "5b", "5c", "5d"]
    assert got["children"] == 3
    for child, a in zip(w["children"], w["answers"], strict=True):
        assert not any(placed(conn, a[(w["lattice"], r)]) for r in ("s1", "s2", "s3", "s4")), (
            "a step still placed"
        )
        assert placed(conn, a[(w["lattice"], "ans")]) and placed(conn, a[(w["six"], "a")])
        # rebuilt in the same call: only 5e counts now, and question 6's state is as it was
        assert state(conn, child, STEP_SKILL) == (1, 1)
        assert state(conn, child, OTHER_SKILL) == (1, 0)
    kept = words_kept(conn, w["key"])
    assert [(k["op"], k["after"]["rid"], k["after"]["slot"], k["after"]["template"]) for k in kept] == [
        ("leave_out", r, "5", "LATTICE") for r in ("s1", "s2", "s3", "s4")
    ]
    assert {k["after"]["label"] for k in kept} == {"5a", "5b", "5c", "5d"}
    assert all(
        k["after"]["why"] == "format" and k["reason"] == "The format confused the children" for k in kept
    )
    assert all(k["staff_id"] == staff for k in kept)


def test_a_paper_of_the_assessment_read_after_the_word_is_left_out_too(conn, worksheet, educator):
    w = worksheet
    leave_steps_out(conn, w, educator[1])
    late = rows.a_child_in(conn, w["section"], "G2", "4", w["tenant"])
    paper = a_paper(conn, w["tenant"], w["template"], late, w["section"], "practice")
    _, a = read(conn, w["tenant"], paper, lattice_answers(w["lattice"], w["six"]))
    conn.execute("select rebuild_child_skill_state(%s)", (late,))  # as its sign-off does

    assert not any(placed(conn, a[(w["lattice"], r)]) for r in ("s1", "s2", "s3", "s4"))
    assert placed(conn, a[(w["lattice"], "ans")])
    assert state(conn, late, STEP_SKILL) == (1, 1)


def test_putting_one_box_back_brings_only_that_box_back_for_every_child(conn, worksheet, educator):
    w = worksheet
    leave_steps_out(conn, w, educator[1])

    got = leave_out.put_back(conn, w["key"], str(w["answers"][1][(w["lattice"], "s2")]), educator[1])

    assert got == {"key": w["key"], "put_back": ["5b"], "children": 3}
    for child, a in zip(w["children"], w["answers"], strict=True):
        assert placed(conn, a[(w["lattice"], "s2")])
        assert not any(placed(conn, a[(w["lattice"], r)]) for r in ("s1", "s3", "s4"))
        assert state(conn, child, STEP_SKILL) == (2, 1)
    last = words_kept(conn, w["key"])[-1]
    assert (last["op"], last["after"]["rid"], last["after"]["slot"], last["after"]["template"]) == (
        "put_back", "s2", "5", "LATTICE",
    )  # fmt: skip
    # a box that is not out has nothing to put back: no row
    again = leave_out.put_back(conn, w["key"], str(w["answers"][0][(w["lattice"], "s2")]), educator[1])
    assert again["put_back"] == [] and len(words_kept(conn, w["key"])) == 5


def test_a_second_leave_out_of_a_box_already_out_writes_no_row(conn, worksheet, educator):
    w = worksheet
    leave_steps_out(conn, w, educator[1])
    before = len(words_kept(conn, w["key"]))

    # pressed again on another child's 5c: one word stands for the assessment, a double press is no second word
    a = w["answers"][2]
    got = leave_out.leave_out(conn, w["key"], str(a[(w["lattice"], "s3")]), ["s1"], "format",
                              "The format confused the children", educator[1])  # fmt: skip

    assert got["left_out"] == [] and len(words_kept(conn, w["key"])) == before
    assert all(state(conn, c, STEP_SKILL) == (1, 1) for c in w["children"])


def test_of_boxes_some_out_and_some_not_only_those_not_out_are_written(conn, worksheet, educator):
    w = worksheet
    a = w["answers"][0]
    first = leave_out.leave_out(conn, w["key"], str(a[(w["lattice"], "s1")]), [], "format",
                                "The format confused the children", educator[1])  # fmt: skip
    assert first["left_out"] == ["5a"] and len(words_kept(conn, w["key"])) == 1

    got = leave_out.leave_out(conn, w["key"], str(a[(w["lattice"], "s2")]), ["s1", "s3"], "other",
                              "Not on the board that week", educator[1])  # fmt: skip

    assert sorted(got["left_out"]) == ["5b", "5c"]
    kept = words_kept(conn, w["key"])
    assert [k["after"]["rid"] for k in kept] == ["s1", "s2", "s3"]
    assert kept[-1]["after"]["why"] == "other" and kept[-1]["reason"] == "Not on the board that week"


def test_the_answer_box_is_left_out_from_its_own_row(conn, worksheet, educator):
    """5e (rid `ans`) is never a sister of 5a, but it can be left out when the ⋯ is pressed on its own row."""
    w = worksheet
    got = leave_out.leave_out(conn, w["key"], str(w["answers"][0][(w["lattice"], "ans")]), [], "printing",
                              "A printing mistake", educator[1])  # fmt: skip
    assert got["left_out"] == ["5e"]
    assert all(not placed(conn, a[(w["lattice"], "ans")]) for a in w["answers"])
    assert all(state(conn, c, STEP_SKILL) == (4, 0) for c in w["children"])


@pytest.fixture
def drawn(conn):
    """Papers drawn for each child of a class (a chosen paper: each child its own template and item rows), one
    assessment: A and C have a lattice at question 5, B a different kind of question there (with the same box
    names), D a lattice at question 6."""
    tenant = rows.tenant(conn)
    tag = uuid.uuid4().hex.upper()
    section = f"LD{tag[:6]}"
    out = {"tenant": tenant}
    for roll, (name, template, slot) in enumerate(
        [("A", "LATTICE", "5"), ("B", "GRID_ADD", "5"), ("C", "LATTICE", "5"), ("D", "LATTICE", "6")], 1
    ):
        child = rows.a_child_in(conn, section, "G2", str(roll), tenant)
        item = an_item(conn, tenant, f"drawn/{tag}{name}/{slot}", template, LATTICE)
        tpl = conn.execute(
            "insert into sheet_template (tenant_id, band, child_id, week, key, batch_id, item_ids)"
            " values (%s, 'G2', %s, %s, %s, %s, %s) returning id",
            (tenant, child, WEEK, json.dumps({"code": f"LD{tag}{name}"}), f"LD{tag}{name}", [item]),
        ).fetchone()["id"]
        paper = a_paper(conn, tenant, tpl, child, section, "custom")
        _, got = read(conn, tenant, paper, [(item, r, None, "blank", STEP_SKILL) for r in LATTICE])
        out[name] = {"child": child, "item": item, "answers": got}
    keys = {
        r["assessment_key"]
        for r in conn.execute(
            "select assessment_key from paper_assessment where child_id = any(%s)",
            ([out[n]["child"] for n in "ABCD"],),
        )
    }
    assert len(keys) == 1, "the fixture: the four papers are one assessment"
    out["key"] = keys.pop()
    return out


def test_on_papers_drawn_per_child_only_the_same_kind_of_question_at_the_same_number_is_left_out(
    conn, drawn, educator
):
    d = drawn
    a = d["A"]
    got = leave_out.leave_out(conn, d["key"], str(a["answers"][(a["item"], "s1")]), [], "not_taught",
                              "Not taught yet", educator[1])  # fmt: skip

    assert got["left_out"] == ["5a"] and got["children"] == 4
    assert not placed(conn, d["A"]["answers"][(d["A"]["item"], "s1")])
    assert not placed(conn, d["C"]["answers"][(d["C"]["item"], "s1")]), "the same kind at the same number"
    assert placed(conn, d["B"]["answers"][(d["B"]["item"], "s1")]), "a different kind of question at number 5"
    assert placed(conn, d["D"]["answers"][(d["D"]["item"], "s1")]), "a lattice at another number"
    assert placed(conn, d["A"]["answers"][(d["A"]["item"], "s2")]), "a box not named"


def test_tally_counts_a_left_out_answer_only_in_left_out(conn, worksheet, educator):
    w = worksheet
    cap = w["captures"][0]
    before = copy_scores.tally(conn, cap)
    assert (before["right"], before["blank"], before["wrong"], before["waiting"], before["left_out"]) == (
        1,
        4,
        1,
        0,
        0,
    )

    leave_steps_out(conn, w, educator[1])
    leave_out.leave_out(conn, w["key"], str(w["answers"][0][(w["lattice"], "ans")]), [], "format",
                        "The format confused the children", educator[1])  # fmt: skip

    t = copy_scores.tally(conn, cap)
    assert (t["right"], t["right_waiting"], t["blank"], t["wrong"], t["unclear"], t["waiting"], t["left_out"]) == (
        0, 0, 0, 1, 0, 0, 5,
    )  # fmt: skip


def test_the_list_of_left_out_answers_is_built_once_for_a_statement(conn):
    """ADR 0302: rebuilt for each answer, it took a staff page past the 7 seconds a page may take."""
    view = conn.execute("select pg_get_viewdef('answer_left_out'::regclass) as d").fetchone()["d"]
    assert view.count("AS MATERIALIZED") == 2
