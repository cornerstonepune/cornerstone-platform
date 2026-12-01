"""Approving a whole class pack records each child's questions as given (ADR 0131, ticket T7), as approving one copy
does: they are not offered to that child again as new. Against the real schema, rolled back."""

import pytest

from engine.w2_print import focus_paper, maker, pack
from tests import test_edit_paper
from tests.test_edit_paper import BY, _ids
from tests.test_maker import _child

conn = test_edit_paper.conn  # the real schema, rolled back
SECTION, OTHER, WEEK = "PACKGIVEN", "PACKGIVENB", "2091-W05"
EASY = [{"skill_set": "SUB.3D3D", "level": "Easy", "n": 3}]


def _waiting(conn, section, rolls):
    kids = [_child(conn, r, section) for r in rolls]
    made = maker.make(conn, section, kids, WEEK, "practice", "each", BY, EASY, approve=False)
    return dict(zip(kids, made["qrs"], strict=True))


def _given(conn, child):
    rows = conn.execute(
        "select item_id, to_char(week, 'IYYY-\"W\"IW') as week from item_exposure where child_id = %s",
        (child,),
    ).fetchall()
    assert {r["week"] for r in rows} <= {WEEK}
    return {str(r["item_id"]) for r in rows}


def test_every_childs_questions_are_recorded_and_no_other_classes(conn):
    mine, theirs = _waiting(conn, SECTION, ["1", "2", "3"]), _waiting(conn, OTHER, ["1"])
    with pytest.raises(ValueError, match="name a person"):
        pack.approve(conn, SECTION, WEEK, "practice", "")
    assert not any(_given(conn, c) for c in [*mine, *theirs]), "waiting or refused: given to no one"
    out = pack.approve(conn, SECTION, WEEK, "practice", BY)
    assert (out["sheets"], out["named"], out["spares"]) == (3, 3, 0)
    for child, qr in mine.items():
        assert _given(conn, child) == set(_ids(conn, qr))
        drawn = focus_paper.plan(conn, child, WEEK, EASY)
        assert not _given(conn, child) & {q["id"] for a in drawn["areas"] for q in a["questions"]}
    assert not any(_given(conn, c) for c in theirs)


def test_a_second_approve_records_nothing_more_and_spares_record_nothing(conn):
    mine = _waiting(conn, SECTION, ["1"])
    qr = next(iter(mine.values()))
    conn.execute(
        "update sheet_instance set child_id = null where qr_code = %s", (qr,)
    )  # a spare of the class
    before = conn.execute("select count(*) as n from item_exposure").fetchone()["n"]
    out = pack.approve(conn, SECTION, WEEK, "practice", BY)
    assert (out["sheets"], out["named"], out["spares"]) == (1, 0, 1)
    assert pack.approve(conn, SECTION, WEEK, "practice", BY)["sheets"] == 0
    assert conn.execute("select count(*) as n from item_exposure").fetchone()["n"] == before
