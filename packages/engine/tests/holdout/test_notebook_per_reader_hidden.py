"""Hidden tests for ADR 0132: the notebook holds a reading on that reader's own record, a hold is earned off, and marking
again lets go only what the child's notebook, as it stands, no longer holds."""

import json

from engine.w3_read import again, marking, profiles
from tests.rows import a_read_paper
from tests.test_notebook_per_reader import (  # noqa: F401
    KIND,
    floors,
    held,
    in_boxes,
    read,
    record,
    stored,
    trusted,
    waiting,
)
from tests.test_profiles import checked, conn, reading  # noqa: F401


def test_both_readers_records_hold_each_on_its_own_count():
    notes = profiles.build(record(8, 3, in_boxes=True) + record(10, 4))
    assert "3 times in 8" in read(notes, in_boxes("24"))["why"]
    assert "4 times in 10" in read(notes, reading("24", 99.0))["why"]


def test_the_record_of_one_kind_says_nothing_of_another():
    notes = profiles.build(record(8, 4, in_boxes=True))
    got = profiles.apply({"1": in_boxes("24")}, notes, lambda slot: "column_grid")["1"]
    assert got == in_boxes("24")


def test_a_digit_this_child_confuses_is_still_held_for_either_reader():
    notes = profiles.build([checked(model_read="17", human_read="47")] * 2)
    assert read(notes, in_boxes("17"))["why"] == "this child's 1 has been read for a 4 before"
    assert read(notes, reading("17"))["why"] == "this child's 1 has been read for a 4 before"


def test_a_reading_held_for_a_digit_counts_as_the_reading_it_was():
    notes = profiles.build([held(why="this child's 2 has been read for a 7 before")])
    assert notes["by_kind"][KIND] == {"checked": 1, "right": 1, "stood_behind": 1, "overturned": 0}


def test_the_rows_it_is_built_from_are_not_changed():
    row = held()
    before = dict(row)
    profiles.build([row])
    assert row == before


def test_what_the_notebook_still_holds_stays_exactly_as_it_is(conn, trusted):  # noqa: F811
    child, rid = waiting(conn, "35")
    why = "this child's 3 has been read for a 8 before"
    capture = conn.execute("select capture_id from item_result where id = %s", (rid,)).fetchone()[
        "capture_id"
    ]
    # two checks of this child in which a 3 was read for an 8, on the same paper
    for n in range(2):
        item = conn.execute(
            "insert into item (tenant_id, item_key, template, rung_code, skill_codes, signal, fmt, spec, responses)"
            " select tenant_id, item_key || %s, template, rung_code, skill_codes, signal, fmt, spec, responses"
            " from item where id = (select item_id from item_result where id = %s) returning id",
            (f"/{n}", rid),
        ).fetchone()["id"]
        res = conn.execute(
            "insert into item_result (tenant_id, capture_id, item_id, rid, raw_read, status, state)"
            " select tenant_id, capture_id, %s, 'a', %s, 'wrong', 'candidate' from item_result where id = %s returning id",
            (
                item,
                json.dumps({"child_answer": "39", "answer_state": "written", "confidence": 95.0, "why": ""}),
                rid,
            ),
        ).fetchone()["id"]
        conn.execute(
            "insert into read_correction (tenant_id, child_id, capture_id, item_result_id, model_read, human_read, by)"
            " select tenant_id, %s, %s, id, '39', '89', 'tester@example.org' from item_result where id = %s",
            (child, capture, res),
        )
    conn.execute(
        "update item_result set raw_read = jsonb_set(raw_read::jsonb, '{why}', to_jsonb(%s::text))::text where id = %s",
        (why, rid),
    )
    before = stored(conn, rid)
    assert profiles.current(conn, child)["confusions"] == {"3>8": 2}
    assert again.remark(conn, child) == 0 and stored(conn, rid) == before


def test_an_answer_a_person_typed_is_never_let_go(conn, trusted):  # noqa: F811
    child, rid = waiting(conn, "35")
    marking.correct(conn, rid, "45", "tester@example.org")
    before = stored(conn, rid)
    assert again.remark(conn, child) == 0 and stored(conn, rid) == before


def test_one_childs_notebook_lets_go_only_that_childs_answers(conn, trusted):  # noqa: F811
    one, mine = waiting(conn, "35")
    _, theirs = waiting(conn, "35")
    assert again.remark(conn, one) == 1
    assert stored(conn, mine)[0] == "correct" and stored(conn, theirs)[0] == "unreadable"


def test_a_right_answer_of_a_kind_not_trusted_waits_with_its_reading(conn, monkeypatch):  # noqa: F811
    """A region reading's: one read in boxes settles whatever its kind's standing (ADR 0133, Nimish, 1 Dec)."""
    monkeypatch.setattr(profiles, "kind_trust", lambda _: {})
    child, rid = by_region(conn, 99.0)
    again.remark(conn, child)
    status, now = stored(conn, rid)
    assert (status, now["child_answer"]) == ("needs_teacher", "35")
    assert now["why"].startswith("read as a right answer; a person checks every answer")


def test_every_trusted_kind_is_let_go_when_a_check_is_made(conn, trusted):  # noqa: F811
    _, rid = waiting(conn, "35")
    again.trusted(conn)
    assert stored(conn, rid)[0] == "correct"


def test_a_reading_that_stands_is_never_newly_held(conn, trusted):  # noqa: F811
    paper = a_read_paper(conn, [{"status": "correct", "read": "35"}])
    assert again.remark(conn, paper["child"]) == 0
    assert stored(conn, paper["results"][0])[0] == "correct"


def by_region(conn, confidence):  # noqa: F811
    """The same held answer, read by region: no boxes in its reading."""
    child, rid = waiting(conn, "35", confidence=confidence)
    conn.execute("update item_result set raw_read = (raw_read::jsonb - 'boxes')::text where id = %s", (rid,))
    return child, rid


def test_a_held_region_reading_asks_the_region_readers_floor(conn, trusted, monkeypatch):  # noqa: F811
    floors(monkeypatch, floor=95)
    child, rid = by_region(conn, 92.0)
    before = stored(conn, rid)
    assert again.remark(conn, child) == 0 and stored(conn, rid) == before
    floors(monkeypatch, floor=90, box_floor=95)
    assert again.remark(conn, child) == 1 and stored(conn, rid)[0] == "correct"


def test_a_held_reading_with_no_confidence_is_under_every_floor(conn, trusted, monkeypatch):  # noqa: F811
    floors(monkeypatch)
    child, rid = waiting(conn, "35", confidence=None)
    before = stored(conn, rid)
    assert again.remark(conn, child) == 0 and stored(conn, rid) == before


def test_a_childs_own_checks_raise_the_floor_that_holds(conn, trusted, monkeypatch):  # noqa: F811
    """The case the review found: ten checks at 93, two wrong, put the box floor at 95; a held 92 must not settle."""
    rows = record(8, 0, in_boxes=True, confidence=93.0)
    rows += [
        checked(fmt=KIND, model_read="8", human_read="61", in_boxes=True, confidence=93.0) for _ in range(2)
    ]
    notes = profiles.build(rows)
    assert notes["box_floor"] == 95 and notes["route"] == []
    monkeypatch.setattr(profiles, "current", lambda *_: notes)
    child, rid = waiting(conn, "35", confidence=92.0)
    before = stored(conn, rid)
    assert again.remark(conn, child) == 0 and stored(conn, rid) == before


def test_an_empty_notebook_has_no_floor():
    r = {"child_answer": "", "answer_state": "illegible", "why": "this child's x", "guess": "35", "boxes": 2}
    assert profiles.as_now(r, {}, KIND)["child_answer"] == "35"
