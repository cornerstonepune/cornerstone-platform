"""ADR 0137 — a person checks only the readings the reader has not earned trust on.

Nimish, 2026-12-04: "statistically it makes no sense to put so many questions for validation"; asked about the
98%-of-the-last-50 rule, "Yes, use that rule"; shown that no reason had reached 98% and that 92% frees only "wrong,
sure" (47 of its newest 50), "Yes, use 92%". Each reason for holding an answer has a standing, counted from the rows:
the share of its newest checked answers on which the person kept the reader's reading."""

import json

import pytest

from engine.checks import audit
from engine.core import settings
from engine.w3_read import again, copy_scores, marking, profiles, reasons
from tests.rows import WAITED, a_read_paper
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
    """What the reasons have earned, as `reasons.trust` hands it to marking: the named ones trusted or not."""
    return {"sure": SURE, "trusted": lambda code: trusted.get(code, False)}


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
        ({**boxed(), "answer_state": "not_found", "why": "its printed question was not found"}, "wrong", "not_found"),
        ({**boxed(), "why": "under the confidence floor"}, "wrong", None),  # a doubt that kept its number: no reason settles it
        (doubt("under the confidence floor; the second reader read 46", "45", second_read="46"), "unreadable", None),
        ({**BLANK, "answer_state": "for_a_person", "why": "not a number: a person reads it"}, "needs_teacher", None),
    ],
)  # fmt: skip
def test_each_held_reading_has_one_reason_from_what_the_reader_recorded(read, status, code):
    assert profiles.reason(read, status, SURE) == code


# ---------------------------------------------------------------- the rule, on one reading

EVERY = dict(wrong_sure=True, wrong=True, blank=True)


def test_a_reason_not_trusted_leaves_its_answers_waiting_exactly_as_before():
    """Must hold 1: no standing yet, or one below the gate: the same status and the same sentence as ADR 0029's."""
    for earned in (standing(), standing(wrong_sure=False, blank=False)):
        for read, status, code in ((boxed(), "wrong", "wrong_sure"), (BLANK, "blank", "blank")):
            got, codes, _, now = marking.mark_read(SPEC, KEY, read, reasons=earned)
            assert (got, codes, now["why"], now["reason"]) == (
                "needs_teacher",
                [],
                marking.HELD[status],
                code,
            )
            assert now["guess"] == read["child_answer"]
            as_before = marking.mark_read(SPEC, KEY, read)[3]
            assert {k: v for k, v in now.items() if k != "reason"} == as_before, "as with no rule"


def test_a_trusted_reason_settles_its_answers_as_code_marks_them():
    """Must hold 2 and 5: a wrong stays wrong and a blank blank, with no reason to wait; working shown is kept."""
    earned = standing(wrong_sure=True, blank=True)
    status, _, working, now = marking.mark_read(SPEC, KEY, boxed(working_shown="partial"), reasons=earned)
    assert (status, working, now["why"], now["guess"]) == ("wrong", "partial", "", "")
    assert now["reason"] == "wrong_sure"
    status, _, working, now = marking.mark_read(SPEC, KEY, boxed(), reasons=earned)
    assert (status, working) == ("wrong", "none"), "wrong, and wrong with working, are two signals"
    status, _, _, now = marking.mark_read(SPEC, KEY, BLANK, reasons=earned)
    assert (status, now["why"], now["reason"]) == ("blank", "", "blank")


def test_a_mistake_code_names_is_named_on_a_wrong_answer_settled_alone():
    key = {**KEY, "misconceptions": {"NO_REGROUP": 45}}
    got = marking.mark_read(SPEC, key, boxed(), reasons=standing(wrong_sure=True))
    assert got[:2] == ("wrong", ["NO_REGROUP"])


def test_trust_in_one_reason_is_not_trust_in_another():
    earned = standing(wrong_sure=True)
    for read in (boxed(confidence=90.0), BLANK):  # read as wrong, any other; read as blank
        assert marking.mark_read(SPEC, KEY, read, reasons=earned)[0] == "needs_teacher"


def test_an_answer_already_waiting_settles_when_marked_again():
    waiting = marking.mark_read(SPEC, KEY, boxed(), reasons=standing())[3]
    status, _, _, now = marking.mark_read(SPEC, KEY, waiting, reasons=standing(wrong_sure=True))
    assert (status, now["why"], now["guess"], now["child_answer"]) == ("wrong", "", "", "45")


def test_a_share_of_what_a_trusted_reason_settles_is_still_checked():
    """Must hold 3: the sample is `spot_checked`'s, and the reason says it is a spot-check."""
    earned = standing(wrong_sure=True, blank=True)
    status, codes, _, now = marking.mark_read(SPEC, KEY, boxed(), spot=True, reasons=earned)
    assert (status, codes, now["guess"]) == ("needs_teacher", [], "45")
    assert now["why"] == "read as a wrong answer" + SPOT
    status, _, _, now = marking.mark_read(SPEC, KEY, BLANK, spot=True, reasons=earned)
    assert (status, now["why"]) == ("needs_teacher", "read as blank" + SPOT)
    # a reason not trusted is not a spot-check: every one of its answers waits, and says the old reason
    held = marking.mark_read(SPEC, KEY, boxed(), spot=True, reasons=standing())[3]
    assert held["why"] == marking.HELD["wrong"]


# Every shape of reading the reader did not stand behind, as the readers write it.
DOUBTS = {
    "unsure, with a guess": doubt("under the confidence floor", "45", boxes=2, inked=2),
    "ink but no number": doubt("ink in the box but no number", boxes=2, inked=1),
    "ink, another count": doubt("3 boxes hold ink but the reader saw 45", "45", boxes=3, inked=3),
    "not found": {**doubt("its printed question was not found where the page lines up"), "answer_state": "not_found"},
    "numbers not split": doubt("4 numbers in the region for 2 answers"),
    "the second reader's guess": doubt("ink in the box but no number", "45", guess_by="shown with 6", boxes=2, inked=2),
    "two readers disagree": doubt("under the confidence floor; the second reader read 46", "45", second_read="46"),
    "the notebook's hold": doubt("this child's 4 has been read for a 9 before", "45"),
    "a tick or a sentence": {**doubt("not a number: a person reads it"), "answer_state": "for_a_person"},
}  # fmt: skip


@pytest.mark.parametrize(
    "left", ["", "45", "35"], ids=["as read", "a wrong number left on it", "the key left on it"]
)
@pytest.mark.parametrize("shape", DOUBTS)
def test_a_reading_the_reader_doubted_waits_though_every_reason_is_trusted(shape, left):
    """No reason's trust settles a doubt, and not because a doubt happens to carry no answer: with a number left on
    the reading (`left`), it still waits. `profiles.reason` never gives a doubt a reason marking settles by."""
    read = {**DOUBTS[shape], "child_answer": left}
    for spot in (False, True):
        status, _, _, now = marking.mark_read(
            SPEC, KEY, read, spot=spot, reasons=standing(**EVERY, right=True)
        )
        assert status in ("needs_teacher", "unreadable"), f"{shape}: marked {status} with no person"
        assert now.get("reason") not in reasons.ACTS
    for found in ("wrong", "blank", "correct"):
        assert profiles.reason(read, found, SURE) not in (*reasons.ACTS, "right")


@pytest.mark.parametrize("boxes", [True, False])
@pytest.mark.parametrize("spot", [True, False])
@pytest.mark.parametrize("gate", [None, marking.UNTRUSTED, {"n": 50, "right": 50, "trusted": True}])
def test_a_right_answer_is_marked_as_it_was(gate, spot, boxes):
    """Must hold 6: ADR 0032's gate, ADR 0133's key and the spot-check of right answers, whatever reasons are trusted."""
    read = boxed("35") if boxes else {k: v for k, v in boxed("35").items() if k not in ("boxes", "inked")}
    was = marking.mark_read(SPEC, KEY, read, gate, spot=spot)
    earned = standing(right=True, **EVERY)
    status, codes, working, now = marking.mark_read(SPEC, KEY, read, gate, spot=spot, reasons=earned)
    assert (status, codes, working, {k: v for k, v in now.items() if k != "reason"}) == was


# ---------------------------------------------------------------- the standing, from the rows

HELD_WRONG, HELD_BLANK = marking.HELD["wrong"], marking.HELD["blank"]
SURE_WRONG = boxed(
    why=HELD_WRONG, guess="45"
)  # as stored while it waited: read as wrong, the box reader sure
OTHER_WRONG = boxed(confidence=90.0, why=HELD_WRONG, guess="45")  # read as wrong, any other
A_BLANK = {**BLANK, "why": HELD_BLANK, "guess": ""}


def stored(conn, rid):  # noqa: F811
    r = conn.execute("select status, raw_read from item_result where id = %s", (rid,)).fetchone()
    return r["status"], json.loads(r["raw_read"])


def put(conn, ids, read):  # noqa: F811
    conn.execute("update item_result set raw_read = %s where id = any(%s)", (json.dumps(read), ids))


def checks(conn, n, typed="45", minutes=1, read=SURE_WRONG):  # noqa: F811
    """`n` answers of one paper, each checked `minutes` from now (so they are the newest checks) by a person who
    typed `typed` → the paper. The reading is a wrong answer the box reader was sure of unless `read` says otherwise."""
    paper = a_read_paper(conn, [{"status": "needs_teacher", "read": "45", "typed": typed}] * n)
    put(conn, paper["results"], read)
    conn.execute(
        "update read_correction set created_at = now() + make_interval(mins => %s) where capture_id = %s",
        (minutes, paper["capture"]),
    )
    return paper


def answer(conn, read, status="needs_teacher", state="candidate", fmt="column"):  # noqa: F811
    """One answer no person has typed the reading of, stored as marking left it → its id."""
    one = {"status": status, "read": read["child_answer"], "state": state, "why": read.get("why", "")}
    paper = a_read_paper(conn, [one], fmt=fmt)
    put(conn, paper["results"], read)
    return paper["results"][0]


@pytest.fixture
def window_of_three(conn, monkeypatch):  # noqa: F811
    settings.put(conn, "marking.reason_window", 3)
    monkeypatch.setattr(marking, "spot_rate", lambda _: 0)


def test_every_number_of_the_rule_is_a_seeded_row_read_each_time(conn):  # noqa: F811
    rows = {r["key"]: r for r in settings.seed("thresholds.json", "thresholds")}
    seeded = [rows[f"marking.reason_{k}"] for k in ("gate", "window", "confident", "lookback")]
    assert [r["value"] for r in seeded] == [0.92, 50, 99, 5000]
    assert all("ADR 0137" in r["description"] for r in seeded)
    settings.put(conn, "marking.reason_confident", 90)
    assert reasons.trust(conn)["sure"] == 90, "read from its row each time"


def test_a_reasons_standing_is_its_newest_checks_counted_from_the_rows(conn, window_of_three):  # noqa: F811
    """Must hold 7 and 4: kept is the person's reading equal to the reader's; trust is a full window at the gate, and
    newer checks that fall below it take the trust away. The window and the gate are their rows, read each time."""
    checks(conn, 2)
    checks(conn, 1, typed="4 5", minutes=2)  # the same reading, as `profiles._norm` reads it
    assert reasons.standing(conn)["wrong_sure"] == {"n": 3, "kept": 3, "trusted": True}
    checks(conn, 1, typed="46", minutes=3)  # the person changed the reading: 2 of the newest 3
    assert reasons.standing(conn)["wrong_sure"] == {"n": 3, "kept": 2, "trusted": False}
    settings.put(conn, "marking.reason_gate", 0.6)
    assert reasons.standing(conn)["wrong_sure"] == {"n": 3, "kept": 2, "trusted": True}
    settings.put(conn, "marking.reason_gate", 0.98)
    settings.put(conn, "marking.reason_window", 2)
    assert reasons.standing(conn)["wrong_sure"] == {"n": 2, "kept": 1, "trusted": False}
    checks(conn, 2, minutes=4)
    assert reasons.standing(conn)["wrong_sure"] == {"n": 2, "kept": 2, "trusted": True}, "earned again"


def test_46_of_50_is_trust_and_45_of_50_or_46_of_49_is_not(conn):  # noqa: F811
    """The seeded rule at its edge (0.92 of the newest 50), on exactly these checks: the lookback is set to them."""
    assert [settings.threshold(conn, f"marking.reason_{k}", 0) for k in ("gate", "window")] == [0.92, 50]
    checks(conn, 46)
    checks(conn, 3, typed="46", minutes=2)
    settings.put(conn, "marking.reason_lookback", 49)
    assert reasons.standing(conn)["wrong_sure"] == {"n": 49, "kept": 46, "trusted": False}, "a short window"
    checks(conn, 1, typed="46", minutes=3)
    settings.put(conn, "marking.reason_lookback", 50)
    assert reasons.standing(conn)["wrong_sure"] == {"n": 50, "kept": 46, "trusted": True}
    checks(conn, 1, typed="46", minutes=4)
    assert reasons.standing(conn)["wrong_sure"] == {"n": 50, "kept": 45, "trusted": False}


def test_a_missing_row_trusts_nobody(conn, window_of_three):  # noqa: F811
    """The code's own defaults make trust impossible: a setting that is not there never settles a child's answer."""
    checks(conn, 3)
    assert reasons.standing(conn)["wrong_sure"]["trusted"]
    for key in ("gate", "window", "lookback", "confident"):
        was = settings.threshold(conn, f"marking.reason_{key}", None)
        conn.execute("delete from config where key = %s", (f"marking.reason_{key}",))
        assert not any(s["trusted"] for s in reasons.standing(conn).values()), (
            f"no {key} row, and a reason is trusted"
        )
        assert not reasons.trust(conn)["trusted"]("wrong_sure")
        settings.put(conn, f"marking.reason_{key}", was)
    assert reasons.standing(conn)["wrong_sure"]["trusted"]


def test_only_the_newest_checks_are_looked_at(conn, window_of_three):  # noqa: F811
    """`marking.reason_lookback` bounds the read: a reason that cannot fill its window among the newest checks of any
    reason is not trusted, however many it has further back. Newest is by when the person checked."""
    old = checks(conn, 3, minutes=1)
    checks(
        conn, 4, typed="35", minutes=2, read=boxed("35", why=WAITED["correct"], guess="35")
    )  # read as right
    settings.put(conn, "marking.reason_lookback", 4)
    assert reasons.standing(conn)["wrong_sure"] == {"n": 0, "kept": 0, "trusted": False}
    settings.put(conn, "marking.reason_lookback", 7)
    assert reasons.standing(conn)["wrong_sure"] == {"n": 3, "kept": 3, "trusted": True}
    # the paper's own date does not matter: checked last, it is the newest
    settings.put(conn, "marking.reason_lookback", 3)
    conn.execute("update capture set created_at = now() - interval '9 days' where id = %s", (old["capture"],))
    at = "update read_correction set created_at = now() + interval '5 minutes' where capture_id = %s"
    conn.execute(at, (old["capture"],))
    assert reasons.standing(conn)["wrong_sure"] == {"n": 3, "kept": 3, "trusted": True}


def test_sure_or_not_follows_todays_row_whatever_reason_the_reading_carries(conn, window_of_three, reads):  # noqa: F811
    """The reason marking left on a reading says it was wrong; whether it was sure is asked of what the reader
    recorded, against `marking.reason_confident` as it stands. Nothing is marked again to find out."""
    checks(conn, 3, read={**SURE_WRONG, "reason": "wrong_sure"})  # confidence 99
    full, none = {"n": 3, "kept": 3, "trusted": True}, {"n": 0, "kept": 0, "trusted": False}
    assert reasons.standing(conn) == {"wrong_sure": full, "wrong": none, "blank": none}
    settings.put(conn, "marking.reason_confident", 99.5)
    assert reasons.standing(conn) == {"wrong_sure": none, "wrong": full, "blank": none}
    assert reads["rows"] == 0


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
    assert (status, now["why"]) == ("needs_teacher", HELD_WRONG)


def test_the_answers_already_waiting_settle_at_the_next_check(conn, window_of_three):  # noqa: F811
    """What waits on live is settled by the path a person's check already runs (`again.trusted`), never by hand."""
    by_region = {"child_answer": "", "answer_state": "blank", "why": HELD_BLANK, "guess": ""}
    sure, blank, other, region = (answer(conn, r) for r in (SURE_WRONG, A_BLANK, OTHER_WRONG, by_region))
    before = [stored(conn, r) for r in (sure, blank, other, region)]
    again.trusted(conn)
    assert [stored(conn, r) for r in (sure, blank, other, region)] == before, "no reason is trusted yet"
    checks(conn, 3)
    assert again.trusted(conn) >= 1
    status, now = stored(conn, sure)
    assert (status, now["child_answer"], now["why"], now["guess"]) == ("wrong", "45", "", "")
    assert now["reason"] == "wrong_sure"
    assert [stored(conn, r) for r in (blank, other, region)] == before[1:], "each reason earns its own trust"
    assert again.trusted(conn) == 0, "the second time changes nothing"
    # blanks earn theirs: the one read in boxes and the one read by region both settle
    checks(conn, 3, typed="", minutes=2, read=A_BLANK)
    again.trusted(conn)
    assert [stored(conn, r)[0] for r in (blank, region, other)] == ["blank", "blank", "needs_teacher"]


def test_trust_lost_reaches_what_was_settled_and_not_what_was_signed_off(conn, window_of_three):  # noqa: F811
    """A wrong and a blank read by region (no `boxes`), of a kind the reader is not trusted on, settled while their
    reasons were trusted: nothing but the reason on them says so. When the trust is lost they wait again, as every
    answer of that reason does; the same reading on a paper a person has signed off is that person's, and stays."""
    wrong = {
        "child_answer": "45",
        "answer_state": "written",
        "confidence": 95.0,
        "why": "",
        "reason": "wrong",
    }
    blank = {"child_answer": "", "answer_state": "blank", "confidence": 100.0, "why": "", "reason": "blank"}
    kind = "reason_lost"  # a kind of the test's own: the reader has no standing on it
    settled = [answer(conn, wrong, "wrong", fmt=kind), answer(conn, blank, "blank", fmt=kind)]
    signed = [
        answer(conn, wrong, "wrong", "confirmed", kind),
        answer(conn, blank, "blank", "confirmed", kind),
    ]
    before = [stored(conn, r) for r in settled + signed]
    checks(conn, 3, read=OTHER_WRONG)
    checks(conn, 3, typed="", read=A_BLANK)
    again.trusted(conn)
    assert [stored(conn, r) for r in settled + signed] == before, (
        "both reasons are trusted: nothing to change"
    )
    checks(conn, 1, typed="46", minutes=2, read=OTHER_WRONG)
    checks(conn, 1, typed="7", minutes=2, read=A_BLANK)
    assert again.trusted(conn) == 2
    assert [(s, r["why"], r["guess"]) for s, r in map(lambda i: stored(conn, i), settled)] == [
        ("needs_teacher", HELD_WRONG, "45"),
        ("needs_teacher", HELD_BLANK, ""),
    ]
    assert [stored(conn, r) for r in signed] == before[2:]


ALONE = "wrong or blank answers stand on the engine's reading alone"


def test_the_audit_names_what_stands_alone_on_a_reason_not_trusted_now(conn, window_of_three):  # noqa: F811
    """`engine audit` is not satisfied by a reason being there: it must be one marking settles by, trusted today."""
    alone = audit.no_wrong_or_blank_stands_on_the_engines_reading_alone
    clean = alone(conn)
    region = {"child_answer": "45", "answer_state": "written", "confidence": 95.0, "why": ""}
    answer(conn, {**SURE_WRONG, "why": "", "guess": "", "reason": "wrong_sure"}, "wrong")
    assert alone(conn) == [*clean, f"1 {ALONE} (their reason, wrong_sure, is not trusted now)"]
    checks(conn, 3)
    assert alone(conn) == clean, "settled by a reason that is trusted today"
    answer(conn, {**region, "reason": "unsure"}, "wrong")
    answer(conn, {**region, "reason": "right"}, "blank")
    answer(conn, region, "wrong")
    assert alone(conn) == [
        f"{1 + sum(int(line.split()[0]) for line in clean if line.endswith(ALONE))} {ALONE}",
        *[line for line in clean if not line.endswith(ALONE)],
        f"1 {ALONE} (their reason, right, is not trusted now)",
        f"1 {ALONE} (their reason, unsure, is not trusted now)",
    ]
    checks(conn, 1, typed="46", minutes=2)
    assert f"1 {ALONE} (their reason, wrong_sure, is not trusted now)" in alone(conn), "the trust was lost"


def test_a_copys_tally_counts_what_a_reason_settled_as_wrong_or_blank(conn):  # noqa: F811
    """`copy_scores.tally` told wrong and blank by the reason they waited for; a settled one has none left."""
    paper = a_read_paper(
        conn,
        [
            {"status": "correct", "read": "35"},
            {"status": "needs_teacher", "read": "35", "why": WAITED["correct"]},
            {"status": "needs_teacher", "read": "45", "why": HELD_WRONG},
            {"status": "wrong", "read": "45"},  # settled by a trusted reason: no reason to wait
            {"status": "needs_teacher", "read": "", "why": HELD_BLANK},
            {"status": "blank", "read": ""},  # settled blank
            {"status": "unreadable", "read": "", "why": "under the confidence floor"},
        ],
    )
    got = copy_scores.tally(conn, paper["capture"])
    assert dict(got) == {
        "right": 1,
        "right_waiting": 1,
        "wrong": 2,
        "blank": 2,
        "unclear": 1,
        "waiting": 4,
        "left_out": 0,
    }
    waits = (
        "select count(*) as n from answer_standing where standing = 'waiting' and item_result_id = any(%s)"
    )
    assert got["waiting"] == conn.execute(waits, (paper["results"],)).fetchone()["n"], (
        "no person has typed on these, so it is `answer_standing`'s count"
    )


def test_a_waiting_answer_drawn_for_the_spot_check_says_so(conn, window_of_three, monkeypatch):  # noqa: F811
    rid = answer(conn, SURE_WRONG)
    checks(conn, 3)
    monkeypatch.setattr(marking, "spot_rate", lambda _: 1)
    again.trusted(conn)
    status, now = stored(conn, rid)
    assert (status, now["why"], now["guess"]) == ("needs_teacher", "read as a wrong answer" + SPOT, "45")
    assert again.trusted(conn) == 0, "the second time changes nothing"


def test_a_spot_check_whose_reason_lost_its_trust_says_the_usual_reason(conn, window_of_three):  # noqa: F811
    """The answer waits either way; only its sentence changes, and it must: it is no spot-check any more."""
    rid = answer(conn, {**SURE_WRONG, "why": "read as a wrong answer" + SPOT})
    checks(conn, 3, typed="46")  # the reason's newest checks: none kept
    assert again.trusted(conn) == 1
    status, now = stored(conn, rid)
    assert (status, now["why"], now["guess"]) == ("needs_teacher", HELD_WRONG, "45")
    assert again.trusted(conn) == 0, "the second time changes nothing"


def test_what_was_settled_and_signed_off_takes_no_place_among_the_newest_checks(conn, window_of_three):  # noqa: F811
    """Once a reason is trusted most of what is signed off was settled alone and shown to nobody: no check, so it
    must not push the real checks out of `marking.reason_lookback`, or papers alone would take the trust away."""
    checks(conn, 3)
    settings.put(conn, "marking.reason_lookback", 4)
    unseen = [{"status": "wrong", "read": "45", "state": "confirmed", "why": ""}] * 6
    paper = a_read_paper(conn, unseen)
    put(conn, paper["results"], {**SURE_WRONG, "why": "", "guess": "", "reason": "wrong_sure"})
    newer = "update item_result set confirmed_at = now() + interval '9 minutes' where id = any(%s)"
    conn.execute(newer, (paper["results"],))
    assert reasons.standing(conn)["wrong_sure"] == {"n": 3, "kept": 3, "trusted": True}


def test_a_spot_check_signed_off_is_a_check_and_a_settled_answer_signed_off_is_not(conn, window_of_three):  # noqa: F811
    """Must hold 3 and 7: only what a person was shown moves a standing (`answer_checked`). A wrong the reader
    settled alone and nobody typed is no check when its paper is signed off, so it cannot raise its own standing."""
    checks(conn, 3, typed="46")  # three changed: the window, and nothing in it kept
    settled = answer(
        conn, {**SURE_WRONG, "why": "", "guess": "", "reason": "wrong_sure"}, "wrong", "confirmed"
    )
    spot = {**SURE_WRONG, "why": "read as a wrong answer" + SPOT}
    spot = answer(conn, spot, "wrong", "confirmed")
    at = "update item_result set confirmed_at = now() + interval '9 minutes' where id = any(%s)"
    conn.execute(at, ([settled, spot],))
    assert reasons.standing(conn)["wrong_sure"] == {"n": 3, "kept": 1, "trusted": False}
    seen = conn.execute(
        "select item_result_id from answer_checked where item_result_id = any(%s)", ([settled, spot],)
    )
    assert [r["item_result_id"] for r in seen.fetchall()] == [spot]


def test_what_a_person_says_was_written_stands_whatever_is_trusted(conn, window_of_three):  # noqa: F811
    """Must hold 5: a person's reading goes through `mark`, is a new row, and the reader's own reading is untouched."""
    checks(conn, 3)
    rid = answer(conn, SURE_WRONG)
    again.trusted(conn)
    raw = stored(conn, rid)[1]
    assert marking.correct(conn, rid, "35", "tester@example.org")["status"] == "correct"
    assert stored(conn, rid) == ("correct", raw)
    again.trusted(conn)
    assert stored(conn, rid) == ("correct", raw), "the engine never marks over a person's reading"
    said = conn.execute("select human_read from read_correction where item_result_id = %s", (rid,)).fetchall()
    assert [r["human_read"] for r in said] == ["35"]


# ---------------------------------------------------------------- what the standing costs


@pytest.fixture
def reads(monkeypatch):
    """How many times the standing was read (`reasons.standing`), and how many checked rows it worked out by `mark`."""
    seen = {"standing": 0, "rows": 0}
    standing_, mark = reasons.standing, marking.mark

    def counted(*a):
        seen["standing"] += 1
        return standing_(*a)

    def marked(*a, **k):
        seen["rows"] += 1
        return mark(*a, **k)

    monkeypatch.setattr(reasons, "standing", counted)
    monkeypatch.setattr(marking, "mark", marked)
    return seen


def test_one_paper_reads_the_standing_once_or_never(conn, reads):  # noqa: F811
    paper = checks(conn, 1)
    it = {"id": paper["results"][0], "fmt": "column", "spec": SPEC, "response": KEY}
    judge = marking.verdicts(conn, paper["capture"])
    for read in (boxed("35"), DOUBTS["unsure, with a guess"]):
        judge(it, read)
    assert reads["standing"] == 0, "a right answer and a doubt ask nothing of the reasons"
    for read in (boxed(), BLANK, boxed("46"), boxed(confidence=90.0), BLANK):
        judge(it, read)
    assert reads["standing"] == 1, "five wrong and blank readings of one paper: one read"


def test_marking_again_reads_the_standing_once(conn, reads, monkeypatch):  # noqa: F811
    monkeypatch.setattr(marking, "spot_rate", lambda _: 0)
    waiting = [answer(conn, SURE_WRONG) for _ in range(3)]
    trusts = []
    kind_trust = profiles.kind_trust
    monkeypatch.setattr(profiles, "kind_trust", lambda c: trusts.append(1) or kind_trust(c))
    again.trusted(conn)
    assert (reads["standing"], len(trusts)) == (1, 1), (
        "one read of each standing for every answer marked again"
    )
    marking.correct(conn, waiting[0], "35", "tester@example.org")
    assert (reads["standing"], len(trusts)) == (1, 1), "what a person typed is marked by `mark` alone"


def test_the_read_stops_at_a_window_for_each_reason_it_settles_by(conn, reads):  # noqa: F811
    """200 older checks are never read once the newest hold a window of each reason."""
    settings.put(conn, "marking.reason_window", 3)
    for old in range(40):
        checks(conn, 5, minutes=-1 - old)
    checks(conn, 3, minutes=1, read=OTHER_WRONG)
    checks(conn, 3, typed="", minutes=2, read=A_BLANK)
    checks(conn, 3, minutes=3)
    reads["rows"] = 0
    full = {"n": 3, "kept": 3, "trusted": True}
    assert reasons.standing(conn) == {"wrong_sure": full, "wrong": full, "blank": full}
    assert reads["rows"] == 9, "a window of each reason it settles by, and none of the 200 older checks"


def by_the_view(conn):  # noqa: F811
    """The standing counted from `answer_checked` itself, every row of it: what `reasons.standing` must agree with."""
    by = {c: [] for c in reasons.ACTS}
    for r in conn.execute(
        "select a.label, r.raw_read, i.spec, i.responses, result_response(i.responses, r.rid) as response"
        " from answer_checked a join item_result r on r.id = a.item_result_id join item i on i.id = r.item_id"
        " left join lateral (select max(created_at) as at from read_correction where item_result_id = r.id) k on true"
        " order by coalesce(k.at, r.confirmed_at) desc nulls last, r.id desc"
    ).fetchall():
        raw = json.loads(r["raw_read"])
        code = profiles.reason(raw, marking.mark(r["spec"], marking.response_of(r), raw)[0], SURE)
        if code in by:
            by[code].append(profiles._norm(r["label"]) == profiles._norm(raw.get("child_answer")))
    return {
        c: {"n": len(kept[:3]), "kept": sum(kept[:3]), "trusted": sum(kept[:3]) == 3}
        for c, kept in by.items()
    }


def test_the_read_counts_exactly_the_checks_answer_checked_holds(conn):  # noqa: F811
    """The standing is read from the checks and not through the view (`reasons._CHECKED`); the two never disagree: a
    judgement is no reading, a paper read again is history, and what was signed off unseen is no check."""
    settings.put(conn, "marking.reason_window", 3)
    paper = a_read_paper(
        conn,
        [
            {"status": "needs_teacher", "read": "45", "typed": "45", "why": HELD_WRONG},  # kept
            {"status": "needs_teacher", "read": "45", "typed": "46", "why": HELD_WRONG},  # changed
            {
                "status": "needs_teacher",
                "read": "45",
                "typed": "45",
                "why": HELD_WRONG,
            },  # then judged: no reading
            {
                "status": "wrong",
                "read": "45",
                "state": "confirmed",
                "why": HELD_WRONG,
            },  # signed off after it waited
            {"status": "wrong", "read": "45", "state": "confirmed", "why": ""},  # signed off unseen: no check
            {
                "status": "needs_teacher",
                "read": "",
                "typed": "7",
                "why": HELD_BLANK,
            },  # a blank the person read a 7 in
            {"status": "blank", "read": "", "state": "confirmed", "why": HELD_BLANK},
            {
                "status": "needs_teacher",
                "read": "35",
                "typed": "35",
                "why": WAITED["correct"],
            },  # read as right
            {"status": "unreadable", "read": "", "typed": "45", "why": "under the confidence floor"},
        ],
    )
    soon = "now() + interval '5 minutes'"
    conn.execute(f"update read_correction set created_at = {soon} where capture_id = %s", (paper["capture"],))
    conn.execute(f"update item_result set confirmed_at = {soon} where id = any(%s)", (paper["results"],))
    conn.execute(
        "insert into read_correction (tenant_id, child_id, capture_id, item_result_id, model_read, human_read,"
        " judged, by, created_at) select tenant_id, child_id, capture_id, item_result_id, model_read, human_read,"
        " 'wrong', by, created_at + interval '1 second' from read_correction where item_result_id = %s",
        (paper["results"][2],),
    )
    conn.execute(
        "update item_result set raw_read = (raw_read::jsonb || %s::jsonb)::text where id = any(%s)",
        (json.dumps({"answer_state": "blank"}), [paper["results"][5], paper["results"][6]]),
    )
    gone = checks(conn, 3, typed="46", minutes=9)  # read again since: its checks are history
    conn.execute("update capture set superseded_by = %s where id = %s", (paper["capture"], gone["capture"]))
    got = reasons.standing(conn)
    assert got == by_the_view(conn)
    assert got["wrong"] == {"n": 3, "kept": 2, "trusted": False}
    assert (got["blank"]["n"], got["blank"]["kept"]) == (2, 1)
