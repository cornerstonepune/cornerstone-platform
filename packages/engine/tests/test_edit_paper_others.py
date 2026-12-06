"""One copy's change offered to the other copies of one paper for all, and applied to the ticked ones all or none
(ADR 0131 decisions 2-9). Against the real schema, rolled back."""

import pytest
from pydantic import ValidationError

from engine.api.routes.paper_edit import Others
from engine.core import db, settings
from engine.w2_print import edit_others, edit_paper, given, maker
from tests import test_edit_paper
from tests.test_edit_paper import ASK, BY, SECTION, WEEK, _another, _ids, _row
from tests.test_edit_paper_many import _edits
from tests.test_maker import _child

conn = test_edit_paper.conn  # the real schema, rolled back
ROLLS = ["1", "2", "3", "4", "10"]


def _made(conn, kind="practice", way="same", rolls=ROLLS, approve=False):
    kids = [_child(conn, r, SECTION) for r in rolls]
    made = maker.make(conn, SECTION, kids, WEEK, kind, way, BY, ASK, approve=approve)
    return dict(zip(rolls, made["qrs"], strict=True))


@pytest.fixture
def five(conn):
    """One class practice for all, five children, waiting for approval: {roll: code}."""
    return _made(conn)


def _by_roll(conn, qr):
    return {c["roll_no"]: c for c in edit_others.others(conn, qr)["copies"]}


def _upload(conn, qr):
    conn.execute(
        "insert into capture (tenant_id, path, sheet_instance_id, status)"
        " select tenant_id, 'scan.pdf', id, 'processed' from sheet_instance where qr_code = %s",
        (qr,),
    )


def test_the_others_are_listed_and_the_ticked_ones_changed_each_with_its_own_code_and_row(conn, five):
    ids = _ids(conn, five["1"])
    edit_paper.approve(conn, five["3"], BY)
    first = edit_paper.remove(conn, five["1"], ids[4:], BY)
    said = edit_others.others(conn, first["qr"])
    assert (said["change"]["removed"], said["change"]["added"], said["change"]["at"]) == (ids[4:], [], None)
    assert [q["id"] for q in said["change"]["questions"]] == ids[4:]
    assert said["change"]["withdrew_approval"] is False and said["change"]["uncovered"] == first["uncovered"]
    assert edit_paper.review(conn, first["qr"])["changed_by"] == BY
    assert [c["roll_no"] for c in said["copies"]] == ROLLS[1:], "roll order, the first child not among them"
    assert all(c["can"] and not c["why"] for c in said["copies"])
    assert [c["approved"] for c in said["copies"]] == [False, True, False, False]
    ticked = [five[r] for r in ("10", "2", "3")]
    out = edit_others.apply_to_others(conn, first["qr"], ticked, BY)
    made = {m["roll_no"]: m for m in out["made"]}
    assert list(made) == ["2", "3", "10"]
    assert [m["withdrew_approval"] for m in out["made"]] == [False, True, False]
    assert len({m["qr"] for m in out["made"]} | {first["qr"], *five.values()}) == 9
    for roll, m in made.items():
        assert m["was"] == five[roll] and _ids(conn, m["qr"]) == ids[:4]
        assert _row(conn, m["was"])["print_status"] == "void"
        now = _row(conn, m["qr"])
        assert (now["print_status"], now["approved_by"]) == ("new", None), "approved by no one"
        assert now["key"]["areas"] == _row(conn, m["was"])["key"]["areas"], "still in its assessment"
        (edit,) = _edits(conn, m["was"])
        assert edit["after"]["follows"] == first["qr"] and edit["after"]["removed"] == ids[4:]
    assert _ids(conn, five["4"]) == ids and _row(conn, five["4"])["print_status"] == "new"
    assert not _edits(conn, five["4"]), "the one not ticked is untouched"
    # read again: the ones changed say so, the one left can still take it
    again = _by_roll(conn, first["qr"])
    assert {r: (c["can"], c["was"]) for r, c in again.items()} == {
        "2": (False, five["2"]), "3": (False, five["3"]), "4": (True, None), "10": (False, five["10"]),
    }  # fmt: skip
    assert again["3"]["withdrew_approval"] and not again["2"]["withdrew_approval"]


def test_each_copy_that_cannot_says_why(conn, five):
    ids = _ids(conn, five["1"])
    edit_paper.approve(conn, five["2"], BY)  # only an approved copy is printed
    edit_paper.print_opened(conn, [five["2"]], BY)
    tenant = conn.execute("select tenant_id as t from sheet_instance where qr_code = %s", (five["3"],))
    given.given(conn, tenant.fetchone()["t"], [five["3"]], settings.school_today(conn), BY)
    _upload(conn, five["4"])
    edit_paper.remove(conn, five["10"], ids[5:], BY)
    first = edit_paper.remove(conn, five["1"], ids[4:], BY)
    got = _by_roll(conn, first["qr"])
    assert {r: (c["can"], c["why"], c["state"]) for r, c in got.items()} == {
        "2": (False, "Its print was opened.", "printed"),
        "3": (False, "It was given out.", "printed"),
        "4": (False, "Answers from it are already uploaded.", "printed"),
        "10": (False, "No longer holds a question removed.", "waiting"),
    }
    assert got["10"]["changed_on"] == str(settings.school_today(conn)) and not got["2"]["changed_on"]
    for c in got.values():
        with pytest.raises(ValueError, match=f"roll {c['roll_no']}: "):
            edit_others.apply_to_others(conn, first["qr"], [c["qr"]], BY)


def test_the_fewest_and_the_most_are_each_copys_own(conn, five):
    ids = _ids(conn, five["1"])
    edit_paper.remove(conn, five["2"], ids[:2], BY)
    first = edit_paper.remove(conn, five["1"], ids[4:], BY)
    settings.put(conn, "assessment.min_questions", 4)
    got = _by_roll(conn, first["qr"])
    assert got["2"]["why"] == "Would fall below the fewest (4)." and got["3"]["can"]
    settings.put(conn, "assessment.min_questions", 1)
    put = edit_paper.add(conn, first["qr"], _another(conn, first["qr"])["id"], BY)
    settings.put(conn, "assessment.max_questions", 6)
    got = _by_roll(conn, put["qr"])
    assert got["2"]["can"] and got["3"]["why"] == "Would pass the most (6)."


def test_an_added_question_goes_at_the_same_number_or_at_the_end_of_a_shorter_copy(conn, five):
    ids = _ids(conn, five["1"])
    edit_paper.remove(conn, five["2"], ids[2:], BY)
    moved = edit_paper.remove(conn, five["3"], ids[:1], BY)
    new = _another(conn, five["1"])
    edit_paper.add(conn, five["4"], new["id"], BY)
    first = edit_paper.add(conn, five["1"], new["id"], BY, at=5)
    assert edit_others.others(conn, first["qr"])["change"]["at"] == 5
    got = _by_roll(conn, first["qr"])
    assert got["4"]["why"] == "Already holds the question added." and not got["4"]["can"]
    out = edit_others.apply_to_others(conn, first["qr"], [got[r]["qr"] for r in ("2", "3", "10")], BY)
    now = {m["roll_no"]: _ids(conn, m["qr"]) for m in out["made"]}
    assert now["10"] == [*ids[:4], new["id"], *ids[4:]]
    assert now["2"] == [*ids[:2], new["id"]], "shorter than that: at the end"
    assert now["3"] == [*_ids(conn, moved["qr"])[:4], new["id"], ids[5]]
    (edit,) = _edits(conn, got["2"]["qr"])
    assert edit["after"]["at_position"] == 3 and edit["after"]["added"] == [new["id"]]


def test_a_child_given_the_added_question_lately_may_take_it_with_its_days_said(conn, five):
    new = _another(conn, five["1"])
    conn.execute(
        "insert into item_exposure (tenant_id, child_id, item_id, week, created_at) select tenant_id, child_id, %s,"
        " '2020-01-06', now() - interval '9 days' from sheet_instance where qr_code = %s",
        (new["id"], five["2"]),
    )
    first = edit_paper.add(conn, five["1"], new["id"], BY)
    got = _by_roll(conn, first["qr"])
    assert (got["2"]["can"], got["2"]["given_days"]) == (True, 9) and got["3"]["given_days"] is None
    assert edit_others.others(conn, first["qr"])["exposure_days"] == settings.exposure_days(conn)


def test_a_question_no_longer_used_is_put_on_no_other_copy(conn, five):
    new = _another(conn, five["1"])
    first = edit_paper.add(conn, five["1"], new["id"], BY)
    conn.execute("update item set status = 'retired' where id = %s", (new["id"],))
    assert {c["why"] for c in _by_roll(conn, first["qr"]).values()} == {"That question is no longer used."}


@pytest.mark.parametrize("cause", ["printed", "given", "uploaded", "edited"])
def test_one_ticked_copy_that_cannot_any_more_stops_the_whole_change(conn, five, cause):
    ids = _ids(conn, five["1"])
    first = edit_paper.remove(conn, five["1"], ids[4:], BY)
    ticked = [five[r] for r in ("2", "3", "4")]
    if cause == "printed":
        edit_paper.approve(conn, five["3"], BY)  # only an approved copy is printed
        edit_paper.print_opened(conn, [five["3"]], BY)
    elif cause == "given":
        tenant = conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
        given.given(conn, tenant, [five["3"]], settings.school_today(conn), BY)
    elif cause == "uploaded":
        _upload(conn, five["3"])
    else:
        newer = edit_paper.remove(conn, five["3"], ids[:1], BY)["qr"]
    edits = len(_edits(conn))
    why = {
        "printed": "Its print was opened.",
        "given": "It was given out.",
        "uploaded": "Answers from it are already uploaded.",
        "edited": f"Changed since: use {newer if cause == 'edited' else ''}",
    }[cause]
    with pytest.raises(ValueError, match=f"^roll 3: {why}"):
        edit_others.apply_to_others(conn, first["qr"], ticked, BY)
    assert len(_edits(conn)) == edits, "no history row for any of them"
    assert [_row(conn, five[r])["print_status"] for r in ("2", "4")] == ["new", "new"]
    assert _row(conn, first["qr"])["print_status"] == "new", "the first child's own edit stands"


def test_a_failure_part_way_leaves_every_copy_as_it_was(conn, five, monkeypatch):
    """One request is one transaction (api/deps): the second copy's page failing takes the first back with it."""
    first = edit_paper.remove(conn, five["1"], _ids(conn, five["1"])[4:], BY)
    edits, real, calls = len(_edits(conn)), edit_paper.focus_paper.print_paper, []

    def fails_on_the_second(*a, **k):
        calls.append(a)
        if len(calls) == 2:
            raise RuntimeError("the page could not be made")
        return real(*a, **k)

    monkeypatch.setattr(edit_paper.focus_paper, "print_paper", fails_on_the_second)
    with pytest.raises(RuntimeError), conn.transaction():
        edit_others.apply_to_others(conn, first["qr"], [five["2"], five["3"]], BY)
    assert len(calls) == 2 and len(_edits(conn)) == edits
    assert {_row(conn, five[r])["print_status"] for r in ("2", "3")} == {"new"}


def test_papers_of_their_own_one_childs_paper_and_a_copy_never_edited_ask_nothing(conn):
    each = _made(conn, way="each", rolls=["1", "2"])
    out = edit_paper.remove(conn, each["1"], _ids(conn, each["1"])[:1], BY)
    assert edit_others.others(conn, out["qr"])["copies"] == []
    with pytest.raises(LookupError, match="not a copy of this paper"):
        edit_others.apply_to_others(conn, out["qr"], [each["2"]], BY)
    with pytest.raises(LookupError, match="no change"):
        edit_others.others(conn, each["2"])
    with pytest.raises(LookupError, match="not a paper of this school"):
        edit_others.others(conn, "CS000000")


def test_a_code_of_another_class_kind_or_the_first_child_is_refused_and_nothing_is_changed(conn, five):
    ids = _ids(conn, five["1"])
    away = maker.make(conn, "EDITOTHER", [_child(conn, "1", "EDITOTHER")], WEEK, "practice", "same", BY, ASK)
    home = _made(conn, kind="focus", rolls=["11"])["11"]
    first = edit_paper.remove(conn, five["1"], ids[4:], BY)
    edits = len(_edits(conn))
    for stranger in (away["qrs"][0], home, first["qr"], five["1"], "CS000000"):
        with pytest.raises(LookupError, match="not a copy of this paper"):
            edit_others.apply_to_others(conn, first["qr"], [five["2"], stranger], BY)
    with pytest.raises(ValueError, match="person's name"):
        edit_others.apply_to_others(conn, first["qr"], [five["2"]], " ")
    assert len(_edits(conn)) == edits and _row(conn, five["2"])["print_status"] == "new"


def test_a_home_assessment_made_again_since_is_not_brought_back_by_the_change(conn):
    """The newest home assessment of a week is the week's (`focus_paper.approved`): a change to the earlier copy would
    make it the newest again."""
    home = _made(conn, kind="focus", rolls=["1", "2", "3"])
    two = conn.execute("select child_id from sheet_instance where qr_code = %s", (home["2"],)).fetchone()
    newer = maker.make(conn, SECTION, [str(two["child_id"])], WEEK, "focus", "each", BY, ASK[:1])["qrs"][0]
    first = edit_paper.remove(conn, home["1"], _ids(conn, home["1"])[:1], BY)
    got = _by_roll(conn, first["qr"])
    assert got["2"]["why"] == f"Changed since: use {newer}." and got["3"]["can"]


def test_the_route_takes_codes_once_each():
    assert Others(by=BY, qrs=["CS0000AA"]).qrs == ["CS0000AA"]
    for bad in ([], ["CS0000AA", "CS0000AA"], ["not a code"]):
        with pytest.raises(ValidationError):
            Others(by=BY, qrs=bad)
