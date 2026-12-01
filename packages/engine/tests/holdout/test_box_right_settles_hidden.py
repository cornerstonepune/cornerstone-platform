"""Hidden tests for ADR 0133: only a right answer read in boxes settles alone, and nothing else that holds an answer is lifted."""

import json
import os

import pytest

from engine.core import db
from engine.w3_read import again, marking, profiles
from tests.rows import a_read_paper
from tests.test_box_right_settles import (  # noqa: F401
    KEY,
    NOT_TRUSTED,
    SPEC,
    a_reading,
    none_trusted,
    waits,
)
from tests.test_notebook_per_reader import stored, waiting
from tests.test_profiles import conn  # noqa: F401


def test_a_reading_the_reader_doubted_is_not_settled_by_its_guess():
    doubt = a_reading("", answer_state="illegible", why="under the confidence floor", guess="35")
    assert marking.mark_read(SPEC, KEY, doubt, NOT_TRUSTED)[0] == "unreadable"


def test_a_blank_read_in_boxes_still_waits():
    blank = a_reading("", answer_state="blank")
    status, _, _, read = marking.mark_read(SPEC, KEY, blank, NOT_TRUSTED)
    assert (status, read["why"]) == ("needs_teacher", marking.HELD["blank"])


def test_no_boxes_held_by_the_paper_is_still_a_box_reading():
    """`boxes` in the reading says which reader read it; the number in it does not decide."""
    assert marking.mark_read(SPEC, KEY, a_reading(boxes=0), NOT_TRUSTED)[0] == "correct"


def test_what_the_notebook_holds_stays_held(conn, none_trusted, monkeypatch):  # noqa: F811
    notes = {"routed": {True: {"column": {"stood_behind": 8, "overturned": 3}}}, "box_floor": 70, "floor": 70}
    monkeypatch.setattr(profiles, "current", lambda *_: notes)
    _, rid = waiting(conn, "35")
    before = stored(conn, rid)
    again.trusted(conn)
    assert stored(conn, rid) == before


def test_a_held_reading_under_the_childs_floor_stays_held(conn, none_trusted, monkeypatch):  # noqa: F811
    notes = {"routed": {}, "confusions": {}, "floor": 70, "box_floor": 95}
    monkeypatch.setattr(profiles, "current", lambda *_: notes)
    _, rid = waiting(conn, "35", confidence=92.0)
    before = stored(conn, rid)
    again.trusted(conn)
    assert stored(conn, rid) == before


def test_where_the_second_reader_disagreed_it_stays_held(conn, none_trusted):  # noqa: F811
    _, rid = waiting(conn, "35", second_read="85")
    before = stored(conn, rid)
    again.trusted(conn)
    assert stored(conn, rid) == before


def test_an_answer_drawn_for_the_spot_check_goes_on_waiting(conn, none_trusted, monkeypatch):  # noqa: F811
    monkeypatch.setattr(marking, "spot_rate", lambda _: 1)
    _, rid = waits(conn)
    again.trusted(conn)
    status, now = stored(conn, rid)
    assert status == "needs_teacher" and now["child_answer"] == "35"


@pytest.mark.parametrize("typed", ["45", "35"])
def test_an_answer_a_person_typed_is_never_marked_from_the_reading(conn, none_trusted, typed):  # noqa: F811
    _, rid = waits(conn)
    marking.correct(conn, rid, typed, "tester@example.org")
    before = stored(conn, rid)
    again.trusted(conn)
    assert stored(conn, rid) == before


def test_an_answer_signed_off_is_never_touched(conn, none_trusted):  # noqa: F811
    _, rid = waits(conn)
    conn.execute("update item_result set status = 'wrong', state = 'confirmed' where id = %s", (rid,))
    before = stored(conn, rid)
    again.trusted(conn)
    assert stored(conn, rid) == before


def test_a_trusted_kinds_region_answer_still_leaves_the_queue_beside_the_box_ones(conn, monkeypatch):  # noqa: F811
    sure = {"n": 50, "right": 50, "trusted": True, "to_trust": 0}
    monkeypatch.setattr(profiles, "kind_trust", lambda _: {"column": sure})
    monkeypatch.setattr(marking, "spot_rate", lambda _: 0)
    _, region = waits(conn, boxed=False)
    _, boxed = waits(conn)
    again.trusted(conn)
    assert stored(conn, region)[0] == stored(conn, boxed)[0] == "correct"


def test_kinds_given_still_narrow_the_region_readings(conn, none_trusted):  # noqa: F811
    """A region answer of a kind nobody named is not marked again: what it was stands, whatever the rule now says of it."""
    paper = a_read_paper(conn, [{"status": "unreadable", "read": "45"}])
    rid = paper["results"][0]
    raw = json.dumps(a_reading("45", boxed=False))
    conn.execute("update item_result set raw_read = %s where id = %s", (raw, rid))
    again.trusted(conn)
    assert stored(conn, rid)[0] == "unreadable"


def test_each_childs_held_answers_ask_that_childs_own_notebook_in_one_run(conn, none_trusted, monkeypatch):  # noqa: F811
    """From the review of #978: one run over three children, and only the one whose notebook lets go has its answer marked."""
    strict = {"floor": 70, "box_floor": 95, "routed": {}, "confusions": {}}
    lenient = {**strict, "box_floor": 70}
    held = [waiting(conn, "35", confidence=92.0) for _ in range(3)]
    monkeypatch.setattr(
        profiles, "current", lambda _, child: lenient if str(child) == str(held[1][0]) else strict
    )
    again.trusted(conn)
    assert [stored(conn, rid)[0] for _, rid in held] == ["unreadable", "correct", "unreadable"]


# ---------------------------------------------------------------- from the review of the first build


@pytest.mark.parametrize("text", ["1059", "1040", "1060", "1049"])
def test_an_estimate_near_its_key_still_waits_for_its_kind(text):
    """Nimish was asked of a reading that EQUALS the right answer; a misread has many values near one to land on."""
    key = {"rid": "a", "answer": 1050, "tolerance": 10, "kind": "digits"}
    status, _, _, read = marking.mark_read({}, key, a_reading(text), NOT_TRUSTED)
    assert status == "needs_teacher" and read["why"].startswith(
        "read as a right answer; a person checks every"
    )


def test_an_estimate_read_as_its_very_key_settles():
    key = {"rid": "a", "answer": 1050, "tolerance": 10, "kind": "digits"}
    assert marking.mark_read({}, key, a_reading("1050"), NOT_TRUSTED)[0] == "correct"


def test_an_estimate_of_a_trusted_kind_settles_as_before():
    key = {"rid": "a", "answer": 1050, "tolerance": 10, "kind": "digits"}
    sure = {"n": 50, "right": 50, "trusted": True}
    assert marking.mark_read({}, key, a_reading("1059"), sure)[0] == "correct"


def test_a_list_still_waits_for_its_kind():
    """No list read in boxes has been checked, and it is not one reading."""
    key = {"rid": "a", "answer": "2, 4, 6", "kind": "list"}
    for text in ("2, 4, 6", "6, 4, 2"):
        assert marking.mark({}, key, a_reading(text))[0] == "correct"
        assert marking.mark_read({}, key, a_reading(text), NOT_TRUSTED)[0] == "needs_teacher"


@pytest.mark.parametrize("text", ["1264", "1,264"])
def test_a_thousands_comma_is_the_same_number(text):
    key = {"rid": "a", "answer": 1264}
    assert marking.mark_read(SPEC, key, a_reading(text), NOT_TRUSTED)[0] == "correct"


def test_a_check_made_while_answers_are_marked_again_is_never_written_over(conn, none_trusted, monkeypatch):  # noqa: F811
    """A person types what the child wrote between the moment the answers are listed and the moment one is written."""
    _, rid = waits(conn)
    mark_read, done = marking.mark_read, []

    def meanwhile(*a, **k):
        if not done:
            done.append(1)
            marking.correct(conn, rid, "45", "tester@example.org")
        return mark_read(*a, **k)

    monkeypatch.setattr(marking, "mark_read", meanwhile)
    again.trusted(conn)
    assert done and stored(conn, rid)[0] == "wrong"


def test_a_sign_off_made_meanwhile_is_never_written_over(conn, none_trusted, monkeypatch):  # noqa: F811
    _, rid = waits(conn)
    mark_read, done = marking.mark_read, []

    def meanwhile(*a, **k):
        if not done:
            done.append(1)
            conn.execute("update item_result set status = 'wrong', state = 'confirmed' where id = %s", (rid,))
        return mark_read(*a, **k)

    monkeypatch.setattr(marking, "mark_read", meanwhile)
    again.trusted(conn)
    assert done and stored(conn, rid)[0] == "wrong"


def test_a_superseded_reading_is_never_marked_again(conn, none_trusted):  # noqa: F811
    _, rid = waits(conn)
    other = a_read_paper(conn, [{"status": "correct", "read": "35"}])
    conn.execute(
        "update capture set superseded_by = %s where id = (select capture_id from item_result where id = %s)",
        (other["capture"], rid),
    )
    before = stored(conn, rid)
    again.trusted(conn)
    assert stored(conn, rid) == before


TABLES = ["item_result", "item", "capture", "sheet_instance"]


@pytest.fixture
def two_people(conn, none_trusted):  # noqa: F811
    """One answer waiting, in tables of this test's own (committed, so two connections see it; dropped after) → (a person
    who checks, a person whose check marks again, the answer's id)."""
    _, rid = waits(conn)
    item, capture, sheet = conn.execute(
        "select r.item_id, r.capture_id, c.sheet_instance_id from item_result r join capture c on c.id = r.capture_id"
        " where r.id = %s",
        (rid,),
    ).fetchone().values()  # fmt: skip
    rows = {
        t: conn.execute(f"select to_jsonb(x) as x from {t} x where id = %s", (id_,)).fetchone()["x"]
        for t, id_ in zip(TABLES, (rid, item, capture, sheet), strict=True)
    }
    name = f"u133_{os.getpid()}"
    opened = [
        db.Conn.connect(os.environ["TEST_DATABASE_URL"], row_factory=db.dict_row, autocommit=n == 0)
        for n in range(3)
    ]
    setup, one, two = opened
    try:
        setup.execute(f"create schema {name}")
        for t in [*TABLES, "read_correction"]:
            setup.execute(f"create table {name}.{t} (like public.{t} including defaults)")
        for t, row in rows.items():
            cols = ", ".join(f'"{c}"' for c in row)
            setup.execute(
                f"insert into {name}.{t} ({cols}) select {cols} from jsonb_populate_record(null::{name}.{t}, %s::jsonb)",
                (json.dumps(row),),
            )
        for c in (one, two):
            c.execute(f"set search_path = {name}, public")
            c.execute("set lock_timeout = '2s'")
            c.commit()
        yield one, two, rid
    finally:
        one.rollback(), two.rollback()
        setup.execute(f"drop schema if exists {name} cascade")
        for c in opened:
            c.close()


@pytest.mark.parametrize("saved", [True, False], ids=["saved already", "still being saved"])
def test_two_people_at_once_never_lose_what_one_typed(two_people, monkeypatch, saved):
    """The second person's check lists the answers; the first types one of them. Saved or still being saved when the
    second would write it, what was typed stands, and neither waits for the other (a wait is how two checks deadlock)."""
    one, two, rid = two_people
    mark_read, done = marking.mark_read, []

    def meanwhile(*a, **k):
        if not done:
            done.append(1)
            marking.correct(one, rid, "45", "a@example.org")
            if saved:
                one.commit()
        return mark_read(*a, **k)

    monkeypatch.setattr(marking, "mark_read", meanwhile)
    assert again.trusted(two) == 0
    two.commit()
    one.commit()
    assert done and stored(one, rid)[0] == "wrong"


def test_an_answer_nobody_else_is_saving_is_written(two_people):
    _, two, rid = two_people
    assert again.trusted(two) == 1 and stored(two, rid)[0] == "correct"
