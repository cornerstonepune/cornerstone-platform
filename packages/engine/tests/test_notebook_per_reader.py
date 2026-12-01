"""ADR 0132 — a reader's record is its own, and a notebook's hold can be earned off.

Nimish, 2026-12-01: a child's paper read right in its boxes was held, answer by answer, for what the other reader had
misread on an older paper; and the hold, once on, could never come off."""

import json

import pytest

from engine.w3_read import again, marking, profiles
from tests.rows import a_read_paper
from tests.test_profiles import checked, conn, reading  # noqa: F401 — `conn` is the fixture

KIND = "equal_groups"
HOLD = "this child's equal_groups answers were read wrong 2 times in 7; a person checks them"


def record(n, wrong, **kw):
    """`n` checked readings of a kind, the first `wrong` of them not what the child wrote."""
    return [checked(fmt=KIND, model_read="8", human_read="00" if i < wrong else "8", **kw) for i in range(n)]


def held(was="24", why=HOLD, **kw):
    """A checked answer the notebook had held: the reading emptied, what was read kept as the guess."""
    return checked(
        fmt=KIND, model_read="", answer_state="illegible", why=why, guess=was, human_read="24", in_boxes=True, **kw
    )  # fmt: skip


def read(notes, r):
    return profiles.apply({"1": r}, notes, lambda slot: KIND)["1"]


def in_boxes(text, **kw):
    return reading(text, 99.0, boxes=2, **kw)


# ---------------------------------------------------------------- each reader's own record


def test_what_the_region_reader_got_wrong_does_not_hold_a_box_reading():
    notes = profiles.build(record(7, 2))  # the child of the report: 2 of 7, all read by region
    assert read(notes, in_boxes("24")) == in_boxes("24")
    by_region = read(notes, reading("24", 99.0))
    assert (by_region["answer_state"], by_region["guess"]) == ("illegible", "24")
    assert by_region["why"].endswith("were read wrong 2 times in 7; a person checks them")


def test_what_the_box_reader_got_wrong_holds_a_box_reading_and_no_other():
    notes = profiles.build(record(8, 3, in_boxes=True) + record(20, 0))
    got = read(notes, in_boxes("24"))
    assert (got["answer_state"], got["guess"]) == ("illegible", "24")
    assert got["why"].endswith("were read wrong 3 times in 8; a person checks them")
    assert read(notes, reading("24", 99.0)) == reading("24", 99.0)


def test_the_notebook_still_names_every_kind_it_holds_for_either_reader():
    assert profiles.build(record(8, 3, in_boxes=True) + record(20, 0))["route"] == [KIND]
    assert profiles.build(record(20, 0))["route"] == []


def test_the_least_checks_a_record_needs_are_each_readers_own():
    """Five of the box reader's, all wrong, are too few to hold on, however many the region reader has."""
    notes = profiles.build(record(5, 5, in_boxes=True) + record(30, 0))
    assert read(notes, in_boxes("24")) == in_boxes("24")


# ---------------------------------------------------------------- a hold can be earned off


def test_a_held_reading_that_was_right_counts_for_the_reader():
    before = record(7, 2, in_boxes=True)
    assert read(profiles.build(before), in_boxes("24"))["answer_state"] == "illegible"
    notes = profiles.build(before + [held()])  # 2 of 8 is a quarter, no more than a quarter
    assert notes["by_kind"][KIND] == {"checked": 8, "right": 6, "stood_behind": 8, "overturned": 2}
    assert notes["gave_up"]["n"] == 0
    assert read(notes, in_boxes("24")) == in_boxes("24")


def test_a_held_reading_that_was_wrong_counts_against_it():
    notes = profiles.build([held(was="29")])
    assert notes["by_kind"][KIND]["overturned"] == 1 and notes["confusions"] == {"9>4": 1}


def test_a_readers_own_doubt_is_still_not_a_reading_it_stood_behind():
    notes = profiles.build([held(why="under the confidence floor")])
    assert notes["gave_up"] == {"n": 1, "guess_right": 1} and notes["by_kind"][KIND]["stood_behind"] == 0


# ---------------------------------------------------------------- marking again asks the notebook again


@pytest.fixture
def trusted(monkeypatch):
    """Every kind trusted and none spot-checked: what is left to hold an answer is its own reading."""
    sure = {"n": 50, "right": 50, "trusted": True, "to_trust": 0}
    monkeypatch.setattr(profiles, "kind_trust", lambda _: {"column": sure})
    monkeypatch.setattr(marking, "spot_rate", lambda _: 0)


def waiting(conn, guess, **kw):  # noqa: F811
    """One answer (its key is 35) a notebook held when it was read → (the child, the answer's id)."""
    paper = a_read_paper(conn, [{"status": "unreadable", "read": ""}])
    raw = {"child_answer": "", "answer_state": "illegible", "confidence": 99.0, "boxes": 2, "guess": guess}
    raw = {
        **raw,
        "why": "this child's column answers were read wrong 2 times in 7; a person checks them",
        **kw,
    }
    rid = paper["results"][0]
    conn.execute("update item_result set raw_read = %s where id = %s", (json.dumps(raw), rid))
    return paper["child"], rid


def stored(conn, rid):  # noqa: F811
    r = conn.execute("select status, raw_read from item_result where id = %s", (rid,)).fetchone()
    return r["status"], json.loads(r["raw_read"])


def test_a_right_answer_the_notebook_lets_go_is_marked_right(conn, trusted):  # noqa: F811
    child, rid = waiting(conn, "35")
    assert again.remark(conn, child) == 1
    status, now = stored(conn, rid)
    assert (status, now["child_answer"], now["answer_state"], now["why"]) == ("correct", "35", "written", "")
    assert again.remark(conn, child) == 0, "the second time changes nothing"


def test_a_wrong_answer_the_notebook_lets_go_still_waits_for_a_person(conn, trusted):  # noqa: F811
    child, rid = waiting(conn, "45")
    again.remark(conn, child)
    status, now = stored(conn, rid)
    assert (status, now["child_answer"], now["why"]) == ("needs_teacher", "45", marking.HELD["wrong"])


def test_where_the_second_reader_disagreed_it_stays_held(conn, trusted):  # noqa: F811
    child, rid = waiting(conn, "35", second_read="85")
    before = stored(conn, rid)
    assert again.remark(conn, child) == 0 and stored(conn, rid) == before


def test_a_readers_own_doubt_is_never_let_go(conn, trusted):  # noqa: F811
    child, rid = waiting(conn, "35", why="under the confidence floor")
    before = stored(conn, rid)
    assert again.remark(conn, child) == 0 and stored(conn, rid) == before


# ---------------------------------------------------------------- what is let go clears the child's floor as it stands


def floors(monkeypatch, floor=70, box_floor=70):
    """The child's notebook as it stands: nothing held, only a confidence floor for each reader."""
    notes = {"floor": floor, "box_floor": box_floor, "routed": {}, "confusions": {}}
    monkeypatch.setattr(profiles, "current", lambda *_: notes)


def test_a_held_box_reading_under_the_childs_box_floor_stays_held(conn, trusted, monkeypatch):  # noqa: F811
    """The floor is asked when a page is read; a hold let go later must ask it again, or a reading the child's own record
    now says to doubt settles with no person."""
    floors(monkeypatch, box_floor=95)
    child, rid = waiting(conn, "35", confidence=92.0)
    before = stored(conn, rid)
    assert again.remark(conn, child) == 0 and stored(conn, rid) == before


def test_a_held_box_reading_at_the_childs_box_floor_is_let_go(conn, trusted, monkeypatch):  # noqa: F811
    floors(monkeypatch, floor=95, box_floor=90)  # the other reader's floor is no bar to it
    child, rid = waiting(conn, "35", confidence=90.0)
    assert again.remark(conn, child) == 1 and stored(conn, rid)[0] == "correct"
