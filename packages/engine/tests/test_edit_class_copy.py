"""An edited class practice or class assessment copy keeps the assessment it was made in (ADR 0131 decision 10): the
website names one by its copies' `key.areas`. Against the real schema, rolled back."""

import pytest

from engine.w2_print import edit_paper, maker
from tests import test_edit_paper
from tests.test_edit_paper import ASK, BY, SECTION, WEEK, _ids, _row
from tests.test_maker import _child

conn = test_edit_paper.conn  # the real schema, rolled back


def _made(conn, kind):
    return maker.make(conn, SECTION, [_child(conn, "1", SECTION)], WEEK, kind, "same", BY, ASK)["qrs"][0]


def _of(conn, qr, skill):
    return [q["id"] for q in edit_paper.review(conn, qr)["questions"] if q["skill_set"] == skill]


@pytest.mark.parametrize("kind", ["practice", "assessment"])
def test_an_edit_that_empties_a_skill_and_level_leaves_the_class_copy_in_its_assessment(conn, kind):
    qr = _made(conn, kind)
    was = _row(conn, qr)["key"]
    assert len(was["areas"]) == 2
    out = edit_paper.remove(conn, qr, _of(conn, qr, "ADD.2D2D"), BY)
    now = _row(conn, out["qr"])["key"]
    assert now["areas"] == was["areas"] and now["how"] == was["how"]
    assert len(now["items"]) == 4, "the key and the page are the questions it now holds"
    # a second edit, adding a skill and level it never held: still the FIRST copy's
    other = next(q for q in edit_paper.bank(conn, out["qr"], "x", "SUB.3D3D", "Easy")["questions"])
    again = edit_paper.add(conn, out["qr"], other["id"], BY)
    assert _row(conn, again["qr"])["key"]["areas"] == was["areas"]
    assert len(_ids(conn, again["qr"])) == 5


def test_a_home_assessment_says_what_it_now_holds_as_before(conn):
    qr = _made(conn, "focus")
    out = edit_paper.remove(conn, qr, _of(conn, qr, "ADD.2D2D"), BY)
    assert _row(conn, out["qr"])["key"]["areas"] == _row(conn, qr)["key"]["areas"][:1]


def test_a_refused_edit_changes_no_copys_assessment(conn):
    qr = _made(conn, "practice")
    was = _row(conn, qr)["key"]
    edit_paper.print_opened(conn, [qr], BY)
    with pytest.raises(PermissionError):
        edit_paper.remove(conn, qr, _of(conn, qr, "ADD.2D2D"), BY)
    assert _row(conn, qr)["key"] == was
