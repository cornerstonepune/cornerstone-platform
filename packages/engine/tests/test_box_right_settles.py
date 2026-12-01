"""ADR 0133 — a box reading that equals the right answer is marked right without a person, whatever its kind's standing.

Nimish, 2026-12-01: "Yes, mark them right". 320 such readings had been checked by a person; every one was what the child wrote."""

import json

import pytest

from engine.w3_read import again, marking, profiles
from tests.rows import a_read_paper
from tests.test_notebook_per_reader import stored
from tests.test_profiles import conn  # noqa: F401 — the fixture

NOT_TRUSTED = {"n": 50, "right": 41, "trusted": False}
WAITED = (
    "read as a right answer; a person checks every answer of this kind until the reader is trusted on it"
    " (41 of the last 50 right)"
)
SPEC, KEY = {"op": "-", "a": 62, "b": 27}, {"rid": "a", "answer": 35}


def a_reading(text="35", boxed=True, **kw):
    r = {"child_answer": text, "answer_state": "written", "confidence": 99.0, "why": "", "guess": ""}
    return {**r, **({"boxes": 2} if boxed else {}), **kw}


def test_a_right_answer_read_in_boxes_settles_before_its_kind_is_trusted():
    for gate in (NOT_TRUSTED, marking.UNTRUSTED):
        status, codes, _, read = marking.mark_read(SPEC, KEY, a_reading(), gate)
        assert (status, codes, read["why"], read["guess"]) == ("correct", [], "", "")


def test_a_right_answer_read_by_region_still_waits_for_its_kind():
    status, _, _, read = marking.mark_read(SPEC, KEY, a_reading(boxed=False), NOT_TRUSTED)
    assert (status, read["why"], read["guess"]) == ("needs_teacher", WAITED, "35")


def test_a_wrong_answer_read_in_boxes_still_waits():
    status, _, _, read = marking.mark_read(SPEC, KEY, a_reading("45"), NOT_TRUSTED)
    assert (status, read["why"]) == ("needs_teacher", marking.HELD["wrong"])


def test_a_right_answer_read_in_boxes_may_still_be_drawn_for_the_spot_check():
    """The check that would show this decision wrong covers every kind, trusted or not."""
    status, _, _, read = marking.mark_read(SPEC, KEY, a_reading(), NOT_TRUSTED, spot=True)
    assert status == "needs_teacher" and read["why"].startswith("read as a right answer; spot-checked")
    assert "trusted" not in read["why"], "its kind is not trusted, and the reason must not say so"


def test_an_estimate_near_enough_is_not_the_right_answer_itself_and_waits():
    """The box reader settles only a reading that is the key (ADR 0133 §1): near it, a misread has too many ways to pass."""
    estimate = {"rid": "a", "answer": 1050, "tolerance": 10}
    assert marking.mark_read({}, estimate, a_reading("1059"), NOT_TRUSTED)[0] == "needs_teacher"
    assert marking.mark_read({}, estimate, a_reading("1050"), NOT_TRUSTED)[0] == "correct"


@pytest.fixture
def none_trusted(monkeypatch):
    monkeypatch.setattr(profiles, "kind_trust", lambda _: {})
    monkeypatch.setattr(marking, "spot_rate", lambda _: 0)


def waits(conn, **kw):  # noqa: F811
    """One answer (its key is 35) read right and waiting only for its kind's trust → (the child, the answer's id)."""
    paper = a_read_paper(conn, [{"status": "needs_teacher", "read": "35"}])
    raw = json.dumps(a_reading(why=WAITED, guess="35", **kw))
    conn.execute("update item_result set raw_read = %s where id = %s", (raw, paper["results"][0]))
    return paper["child"], paper["results"][0]


def test_the_answers_already_waiting_are_marked_right_at_the_next_check(conn, none_trusted):  # noqa: F811
    _, rid = waits(conn)
    assert again.trusted(conn) >= 1
    status, now = stored(conn, rid)
    assert (status, now["child_answer"], now["why"], now["guess"]) == ("correct", "35", "", "")
    assert again.trusted(conn) == 0, "the second time changes nothing"


def test_a_region_answer_of_a_kind_not_trusted_is_not_touched(conn, none_trusted):  # noqa: F811
    _, rid = waits(conn, boxed=False)
    before = stored(conn, rid)
    again.trusted(conn)
    assert stored(conn, rid) == before


def test_an_answer_waiting_that_is_drawn_for_the_spot_check_says_so(conn, none_trusted, monkeypatch):  # noqa: F811
    """Its mark does not change, so its reason has to: it waits for the spot-check now, not for its kind's trust."""
    monkeypatch.setattr(marking, "spot_rate", lambda _: 1)
    _, rid = waits(conn)
    again.trusted(conn)
    status, now = stored(conn, rid)
    assert status == "needs_teacher" and now["why"].startswith("read as a right answer; spot-checked")
    assert again.trusted(conn) == 0, "the second time changes nothing"
