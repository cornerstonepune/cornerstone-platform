"""Several questions taken off a copy before print in one edit (ADR 0131 decision 1): one new code, one history row, and
refused whole. Against the real schema, rolled back."""

import pytest
from pydantic import ValidationError

from engine.api.routes.paper_edit import Remove
from engine.core import settings
from engine.w2_print import edit_paper
from tests import test_edit_paper
from tests.test_edit_paper import BY, _ids, _row

conn = test_edit_paper.conn  # the real schema, rolled back
paper = test_edit_paper.paper  # a home assessment of one child: four MUL.2D1D Medium, then two 2-digit adds
STRANGER = "00000000-0000-4000-8000-000000000000"


def _edits(conn, qr=None):
    return conn.execute(
        "select row_id, after from change_log where table_name = 'sheet_instance' and op = 'edit_paper'"
        " and (%s::text is null or row_id = %s) order by at, id",
        (qr, qr),
    ).fetchall()


def _untouched(conn, qr, edits):
    """The copy is as it was and no edit was kept."""
    return _row(conn, qr)["print_status"] != "void" and len(_edits(conn)) == edits


def test_three_ticked_come_off_in_one_edit_with_one_code_and_one_row(conn, paper):
    ids = _ids(conn, paper)
    ticked = [ids[5], ids[0], ids[4]]  # ticked in any order
    out = edit_paper.remove(conn, paper, ticked, BY)
    assert out["n"] == 3 and _ids(conn, out["qr"]) == ids[1:4], "the order kept"
    assert _row(conn, paper)["print_status"] == "void"
    assert _row(conn, paper)["replaced_by"] == _row(conn, out["qr"])["id"]
    edits = _edits(conn, paper)
    assert len(edits) == 1
    assert edits[0]["after"]["removed"] == [ids[0], ids[4], ids[5]], "in the paper's order"
    assert edits[0]["after"]["added"] == [] and edits[0]["after"]["qr"] == out["qr"]
    assert len(out["uncovered"]) == 1 and out["uncovered"][0].endswith("· Easy"), out


def test_one_ticked_is_the_same_edit_as_before(conn, paper):
    ids = _ids(conn, paper)
    out = edit_paper.remove(conn, paper, [ids[2]], BY)
    assert out["n"] == 5 and out["uncovered"] == []
    (edit,) = _edits(conn, paper)
    assert edit["after"] == {
        "qr": out["qr"],
        "removed": [ids[2]],
        "added": [],
        "at_position": None,
        "withdrew_approval": True,
    }


def test_a_remove_is_refused_whole_below_the_fewest_and_for_a_question_not_on_the_paper(conn, paper):
    ids, edits = _ids(conn, paper), len(_edits(conn))
    with pytest.raises(LookupError, match="not on this paper"):
        edit_paper.remove(conn, paper, [ids[0], STRANGER], BY)
    with pytest.raises(LookupError, match="not on this paper"):
        edit_paper.remove(conn, paper, [], BY)
    settings.put(conn, "assessment.min_questions", 4)
    with pytest.raises(ValueError, match="at least 4 questions: this would leave 3"):
        edit_paper.remove(conn, paper, ids[:3], BY)
    with pytest.raises(ValueError, match="person's name"):
        edit_paper.remove(conn, paper, ids[:2], " ")
    assert _untouched(conn, paper, edits)
    assert edit_paper.remove(conn, paper, ids[:2], BY)["n"] == 4


def test_the_refusal_past_the_most_counts_the_paper_the_edit_would_make(conn, paper):
    settings.put(conn, "assessment.max_questions", 3)
    with pytest.raises(ValueError, match="at most 3 questions, and this one would have 4"):
        edit_paper.remove(conn, paper, _ids(conn, paper)[:2], BY)


def test_a_printed_or_replaced_copy_and_an_unknown_code_are_refused(conn, paper):
    ids = _ids(conn, paper)
    out = edit_paper.remove(conn, paper, ids[:2], BY)
    edits = len(_edits(conn))
    with pytest.raises(PermissionError, match=out["qr"]):  # replaced meanwhile: the newer code is named
        edit_paper.remove(conn, paper, ids[2:4], BY)
    edit_paper.approve(conn, out["qr"], BY)  # only an approved copy is printed
    edit_paper.print_opened(conn, [out["qr"]], BY)
    with pytest.raises(PermissionError, match="already printed"):
        edit_paper.remove(conn, out["qr"], ids[2:4], BY)
    assert _untouched(conn, out["qr"], edits)
    with pytest.raises(LookupError, match="not a paper of this school"):
        edit_paper.remove(conn, "CS000000", ids[:1], BY)
    assert len(_edits(conn)) == edits


def test_the_route_takes_one_to_forty_ids_once_each_and_the_site_of_before_still_sends_one():
    one, two = STRANGER, STRANGER.replace("8", "9")
    assert Remove(by=BY, item_ids=[one, two]).item_ids == [one, two]
    assert Remove.model_validate({"by": BY, "item_id": one, "at": None}).item_ids == [one]
    for bad in ([], [one, one], ["not an id"], [f"{i:08d}{one[8:]}" for i in range(41)]):
        with pytest.raises(ValidationError):
            Remove(by=BY, item_ids=bad)
