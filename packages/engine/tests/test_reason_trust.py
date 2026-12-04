"""ADR 0137 — a person checks only the readings the reader has not earned trust on.

Nimish, 2026-12-04: "statistically it makes no sense to put so many questions for validation"; asked about the
98%-of-the-last-50 rule, "Yes, use that rule". Each reason for holding an answer has a standing, counted from the rows:
the share of its newest checked answers on which the person kept the reader's reading."""

import json

import pytest

from engine.checks import audit
from engine.core import settings
from engine.w3_read import again, marking, profiles
from tests.rows import a_read_paper
from tests.test_notebook_per_reader import stored
from tests.test_profiles import conn  # noqa: F401 — the fixture

SPEC, KEY = {"op": "-", "a": 62, "b": 27}, {"rid": "a", "answer": 35}
SURE = 99.0  # the test's own value of `marking.reason_confident`
SPOT = "; spot-checked: a person checks every answer drawn for the spot-check"


def boxed(text="45", confidence=99.0, inked=2, **kw):
    """A box reading the reader stood behind: 45 where the key is 35, unless told otherwise."""
    r = {"child_answer": text, "answer_state": "written", "confidence": confidence, "why": "", "guess": ""}
    return {**r, "boxes": 2, "inked": inked, **kw}


BLANK = {"child_answer": "", "answer_state": "blank", "confidence": 100.0, "why": "", "boxes": 2, "inked": 0}


def doubt(why, guess="", **kw):
    return {
        "child_answer": "",
        "answer_state": "illegible",
        "why": why,
        "guess": guess,
        "confidence": 60.0,
        **kw,
    }


def standing(**trusted):
    """Every reason's standing as `marking.reason_trust` gives it, the named ones trusted or not."""
    return {
        "sure": SURE,
        "by": {c: {"n": 50, "kept": 49 if t else 41, "trusted": t} for c, t in trusted.items()},
    }


# ---------------------------------------------------------------- the reason, from the reader's facts


@pytest.mark.parametrize(
    "read, status, code",
    [
        (boxed(), "wrong", "wrong_sure"),
        (boxed(confidence=98.9), "wrong", "wrong"),  # under the seeded confidence
        (boxed(inked=3), "wrong", "wrong"),  # ink in three boxes, two digits read
        ({k: v for k, v in boxed().items() if k not in ("boxes", "inked")}, "wrong", "wrong"),  # read by region
        (boxed(why=marking.HELD["wrong"], guess="45"), "wrong", "wrong_sure"),  # as stored once held: the same
        (BLANK, "blank", "blank"),
        (boxed("35"), "correct", "right"),
        (doubt("under the confidence floor", "45", boxes=2, inked=2), "unreadable", "unsure"),
        (doubt("under the confidence floor", "45"), "unreadable", "unsure"),  # by region: no count of boxes to hold it to
        (doubt("3 boxes hold ink but the reader saw 45", "45", boxes=3, inked=3), "unreadable", "ink"),
        (doubt("ink in the box but no number", boxes=2, inked=1), "unreadable", "ink"),
        (doubt("ink in the box but no number", "45", guess_by="shown with 6", boxes=2, inked=2), "unreadable", "ink"),
        (doubt("4 numbers in the region for 2 answers"), "unreadable", "not_found"),
        ({**BLANK, "answer_state": "not_found", "why": "its printed question was not found"}, "needs_teacher", "not_found"),
        (doubt("this child's 4 has been read for a 9 before", "45"), "unreadable", None),
        (doubt("under the confidence floor; the second reader read 46", "45", second_read="46"), "unreadable", None),
        ({**BLANK, "answer_state": "for_a_person", "why": "not a number: a person reads it"}, "needs_teacher", None),
    ],
)  # fmt: skip
def test_each_held_reading_has_one_reason_from_what_the_reader_recorded(read, status, code):
    assert profiles.reason(read, status, SURE) == code


# ---------------------------------------------------------------- the rule, on one reading


@pytest.mark.parametrize("reasons", [standing(), standing(wrong_sure=False, blank=False)])
def test_a_reason_not_trusted_leaves_its_answers_waiting_exactly_as_before(reasons):
    """Must hold 1: no standing yet, or one below the gate: the same status and the same sentence as ADR 0029's."""
    for read, status, code in ((boxed(), "wrong", "wrong_sure"), (BLANK, "blank", "blank")):
        got, codes, _, now = marking.mark_read(SPEC, KEY, read, reasons=reasons)
        assert (got, codes, now["why"], now["reason"]) == ("needs_teacher", [], marking.HELD[status], code)
        assert now["guess"] == read["child_answer"]
        assert {**now, "reason": None} == {**marking.mark_read(SPEC, KEY, read)[3], "reason": None}, (
            "as with no rule"
        )


def test_a_trusted_reason_settles_its_answers_as_code_marks_them():
    """Must hold 2 and 5: a wrong stays wrong and a blank blank, with no reason to wait; working shown is kept."""
    reasons = standing(wrong_sure=True, blank=True)
    status, _, working, now = marking.mark_read(SPEC, KEY, boxed(working_shown="partial"), reasons=reasons)
    assert (status, working, now["why"], now["guess"], now["reason"]) == (
        "wrong",
        "partial",
        "",
        "",
        "wrong_sure",
    )
    status, _, working, now = marking.mark_read(SPEC, KEY, boxed(), reasons=reasons)
    assert (status, working) == ("wrong", "none"), "wrong, and wrong with working, are two signals"
    status, _, _, now = marking.mark_read(SPEC, KEY, BLANK, reasons=reasons)
    assert (status, now["why"], now["reason"]) == ("blank", "", "blank")


def test_a_mistake_code_names_is_named_on_a_wrong_answer_settled_alone():
    key = {**KEY, "misconceptions": {"NO_REGROUP": 45}}
    assert marking.mark_read(SPEC, key, boxed(), reasons=standing(wrong_sure=True))[:2] == (
        "wrong",
        ["NO_REGROUP"],
    )


def test_trust_in_one_reason_is_not_trust_in_another():
    reasons = standing(wrong_sure=True)
    for read in (boxed(confidence=90.0), BLANK):  # read as wrong, any other; read as blank
        assert marking.mark_read(SPEC, KEY, read, reasons=reasons)[0] == "needs_teacher"


def test_an_answer_already_waiting_settles_when_marked_again():
    waiting = marking.mark_read(SPEC, KEY, boxed(), reasons=standing())[3]
    status, _, _, now = marking.mark_read(SPEC, KEY, waiting, reasons=standing(wrong_sure=True))
    assert (status, now["why"], now["guess"], now["child_answer"]) == ("wrong", "", "", "45")


def test_a_share_of_what_a_trusted_reason_settles_is_still_checked():
    """Must hold 3: the sample is `spot_checked`'s, and the reason says it is a spot-check."""
    reasons = standing(wrong_sure=True, blank=True)
    status, codes, _, now = marking.mark_read(SPEC, KEY, boxed(), spot=True, reasons=reasons)
    assert (status, codes, now["guess"]) == ("needs_teacher", [], "45")
    assert now["why"] == "read as a wrong answer" + SPOT
    status, _, _, now = marking.mark_read(SPEC, KEY, BLANK, spot=True, reasons=reasons)
    assert (status, now["why"]) == ("needs_teacher", "read as blank" + SPOT)
    # a reason not trusted is not a spot-check: every one of its answers waits, and says the old reason
    assert (
        marking.mark_read(SPEC, KEY, boxed(), spot=True, reasons=standing())[3]["why"]
        == marking.HELD["wrong"]
    )


def test_a_reading_the_reader_doubted_waits_whatever_its_reasons_standing():
    unsure = doubt("under the confidence floor", "45", boxes=2, inked=2)
    status, _, _, now = marking.mark_read(SPEC, KEY, unsure, reasons=standing(unsure=True))
    assert (status, now["why"], now["guess"], now["reason"]) == ("unreadable", unsure["why"], "45", "unsure")


@pytest.mark.parametrize("boxes", [True, False])
@pytest.mark.parametrize("spot", [True, False])
@pytest.mark.parametrize("gate", [None, marking.UNTRUSTED, {"n": 50, "right": 50, "trusted": True}])
def test_a_right_answer_is_marked_as_it_was(gate, spot, boxes):
    """Must hold 6: ADR 0032's gate, ADR 0133's key and the spot-check of right answers, whatever reasons are trusted."""
    read = boxed("35") if boxes else {k: v for k, v in boxed("35").items() if k not in ("boxes", "inked")}
    was = marking.mark_read(SPEC, KEY, read, gate, spot=spot)
    reasons = standing(right=True, wrong_sure=True, wrong=True, blank=True)
    status, codes, working, now = marking.mark_read(SPEC, KEY, read, gate, spot=spot, reasons=reasons)
    assert (status, codes, working, {k: v for k, v in now.items() if k != "reason"}) == was


# ---------------------------------------------------------------- the standing, from the rows


def checks(conn, n, typed="45", minutes=1, read=None):  # noqa: F811
    """`n` answers of one paper read `minutes` from now (so they are the newest), each checked by a person who typed
    `typed` → the paper. The reading is a wrong answer the box reader was sure of unless `read` says otherwise."""
    read = read or boxed(why=marking.HELD["wrong"], guess="45")
    paper = a_read_paper(conn, [{"status": "needs_teacher", "read": "45", "typed": typed}] * n)
    conn.execute(
        "update item_result set raw_read = %s where id = any(%s)", (json.dumps(read), paper["results"])
    )
    at = "update capture set created_at = now() + make_interval(mins => %s) where id = %s"
    conn.execute(at, (minutes, paper["capture"]))
    return paper


def waits(conn, read=None):  # noqa: F811
    """One answer no person has seen, waiting as ADR 0029 held it → its id."""
    read = read or boxed(why=marking.HELD["wrong"], guess="45")
    paper = a_read_paper(conn, [{"status": "needs_teacher", "read": read["child_answer"]}])
    conn.execute(
        "update item_result set raw_read = %s where id = %s", (json.dumps(read), paper["results"][0])
    )
    return paper["results"][0]


@pytest.fixture
def window_of_three(conn, monkeypatch):  # noqa: F811
    settings.put(conn, "marking.reason_window", 3)
    monkeypatch.setattr(marking, "spot_rate", lambda _: 0)


def test_the_gate_the_window_and_the_confidence_are_seeded_rows(conn):  # noqa: F811
    rows = {r["key"]: r for r in settings.seed("thresholds.json", "thresholds")}
    seeded = [rows[f"marking.reason_{k}"] for k in ("gate", "window", "confident")]
    assert [r["value"] for r in seeded] == [0.98, 50, 99] and all(
        "ADR 0137" in r["description"] for r in seeded
    )
    settings.put(conn, "marking.reason_confident", 90)
    assert marking.reason_trust(conn)["sure"] == 90, "read from its row each time"


def test_a_reasons_standing_is_its_newest_checks_counted_from_the_rows(conn, window_of_three):  # noqa: F811
    """Must hold 7 and 4: kept is the person's reading equal to the reader's; trust is a full window at the gate, and
    newer checks that fall below it take the trust away. The window and the gate are their rows, read each time."""
    checks(conn, 2)
    checks(conn, 1, typed="4 5", minutes=2)  # the same reading, as `profiles._norm` reads it
    assert marking.reason_trust(conn)["by"]["wrong_sure"] == {"n": 3, "kept": 3, "trusted": True}
    checks(conn, 1, typed="46", minutes=3)  # the person changed the reading: 2 of the newest 3
    assert marking.reason_trust(conn)["by"]["wrong_sure"] == {"n": 3, "kept": 2, "trusted": False}
    settings.put(conn, "marking.reason_gate", 0.6)
    assert marking.reason_trust(conn)["by"]["wrong_sure"] == {"n": 3, "kept": 2, "trusted": True}
    settings.put(conn, "marking.reason_gate", 0.98)
    settings.put(conn, "marking.reason_window", 2)
    assert marking.reason_trust(conn)["by"]["wrong_sure"] == {"n": 2, "kept": 1, "trusted": False}
    checks(conn, 2, minutes=4)
    assert marking.reason_trust(conn)["by"]["wrong_sure"] == {"n": 2, "kept": 2, "trusted": True}, (
        "earned again"
    )


def test_fewer_checks_than_the_window_is_not_trust(conn):  # noqa: F811
    settings.put(conn, "marking.reason_window", 100000)
    checks(conn, 3)
    assert marking.reason_trust(conn)["by"]["wrong_sure"]["trusted"] is False


def test_a_reading_waits_again_when_its_reason_loses_trust(conn, window_of_three):  # noqa: F811
    """Must hold 2 and 4, through `verdicts`, the one door a paper's readings are marked by."""
    paper = checks(conn, 3)
    it = {"id": paper["results"][0], "fmt": "column", "spec": SPEC, "response": KEY}
    status, _, _, now = marking.verdicts(conn, paper["capture"])(it, boxed())
    assert (status, now["why"], now["reason"]) == ("wrong", "", "wrong_sure")
    assert marking.verdicts(conn, paper["capture"])(it, BLANK)[0] == "needs_teacher", (
        "blanks have earned nothing"
    )
    checks(conn, 1, typed="46", minutes=2)
    status, _, _, now = marking.verdicts(conn, paper["capture"])(it, boxed())
    assert (status, now["why"]) == ("needs_teacher", marking.HELD["wrong"])


def test_the_answers_already_waiting_settle_at_the_next_check(conn, window_of_three):  # noqa: F811
    """What waits on live is settled by the path a person's check already runs (`again.trusted`), never by hand."""
    sure, blank = waits(conn), waits(conn, {**BLANK, "why": marking.HELD["blank"], "guess": ""})
    other = waits(conn, boxed(confidence=90.0, why=marking.HELD["wrong"], guess="45"))
    by_region = {"child_answer": "", "answer_state": "blank", "why": marking.HELD["blank"], "guess": ""}
    region = waits(conn, by_region)
    before = [stored(conn, r) for r in (sure, blank, other, region)]
    alone = audit.no_wrong_or_blank_stands_on_the_engines_reading_alone(conn)
    again.trusted(conn)
    assert [stored(conn, r) for r in (sure, blank, other, region)] == before, "no reason is trusted yet"
    checks(conn, 3)
    assert again.trusted(conn) >= 1
    status, now = stored(conn, sure)
    assert (status, now["child_answer"], now["why"], now["guess"], now["reason"]) == (
        "wrong",
        "45",
        "",
        "",
        "wrong_sure",
    )
    assert [stored(conn, r) for r in (blank, other, region)] == before[1:], "each reason earns its own trust"
    said = audit.no_wrong_or_blank_stands_on_the_engines_reading_alone(conn)
    assert said == alone, "`engine audit` knows a trusted reason settled it"
    assert again.trusted(conn) == 0, "the second time changes nothing"
    # blanks earn theirs: the one read in boxes and the one read by region both settle
    checks(conn, 3, typed="", minutes=2, read={**BLANK, "why": marking.HELD["blank"], "guess": ""})
    again.trusted(conn)
    assert [stored(conn, r)[0] for r in (blank, region, other)] == ["blank", "blank", "needs_teacher"]
    # and a newer check the person changed takes the trust away: what no person has seen waits again
    checks(conn, 1, typed="46", minutes=3)
    again.trusted(conn)
    status, now = stored(conn, sure)
    assert (status, now["why"], now["guess"]) == ("needs_teacher", marking.HELD["wrong"], "45")


def test_a_waiting_answer_drawn_for_the_spot_check_says_so(conn, window_of_three, monkeypatch):  # noqa: F811
    rid = waits(conn)
    checks(conn, 3)
    monkeypatch.setattr(marking, "spot_rate", lambda _: 1)
    again.trusted(conn)
    status, now = stored(conn, rid)
    assert (status, now["why"], now["guess"]) == ("needs_teacher", "read as a wrong answer" + SPOT, "45")
    assert again.trusted(conn) == 0, "the second time changes nothing"


def test_a_spot_check_signed_off_is_a_check_and_a_settled_answer_signed_off_is_not(conn, window_of_three):  # noqa: F811
    """Must hold 3 and 7: only what a person was shown moves a standing (`answer_checked`)."""
    checks(conn, 3, typed="46")  # three changed: the window, and nothing in it kept
    settled = waits(conn, boxed(reason="wrong_sure"))
    spot = waits(conn, boxed(why="read as a wrong answer" + SPOT, guess="45"))
    conn.execute(
        "update capture set created_at = now() + interval '9 minutes' where id in"
        " (select capture_id from item_result where id = any(%s))",
        ([settled, spot],),
    )
    conn.execute(
        "update item_result set state = 'confirmed', status = 'wrong' where id = any(%s)", ([settled, spot],)
    )
    assert marking.reason_trust(conn)["by"]["wrong_sure"] == {"n": 3, "kept": 1, "trusted": False}


def test_what_a_person_says_was_written_stands_whatever_is_trusted(conn, window_of_three):  # noqa: F811
    """Must hold 5: a person's reading goes through `mark`, is a new row, and the reader's own reading is untouched."""
    checks(conn, 3)
    rid = waits(conn)
    again.trusted(conn)
    raw = stored(conn, rid)[1]
    assert marking.correct(conn, rid, "35", "tester@example.org")["status"] == "correct"
    assert stored(conn, rid) == ("correct", raw)
    again.trusted(conn)
    assert stored(conn, rid) == ("correct", raw), "the engine never marks over a person's reading"
    said = conn.execute("select human_read from read_correction where item_result_id = %s", (rid,)).fetchall()
    assert [r["human_read"] for r in said] == ["35"]
