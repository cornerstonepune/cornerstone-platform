"""ADR 0137 — a person checks only the readings the reader has not earned trust on.

Nimish, 2026-12-04: "statistically it makes no sense to put so many questions for validation"; asked about the
98%-of-the-last-50 rule, "Yes, use that rule". Each reason for holding an answer has a standing, counted from the rows:
the share of its newest checked answers on which the person kept the reader's reading."""

import json

import pytest

from engine.checks import audit
from engine.core import settings
from engine.w3_read import again, marking, profiles, reasons
from tests.rows import WAITED, a_read_paper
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
        (doubt("under the confidence floor; the second reader read 46", "45", second_read="46"), "unreadable", None),
        ({**BLANK, "answer_state": "for_a_person", "why": "not a number: a person reads it"}, "needs_teacher", None),
    ],
)  # fmt: skip
def test_each_held_reading_has_one_reason_from_what_the_reader_recorded(read, status, code):
    assert profiles.reason(read, status, SURE) == code


# ---------------------------------------------------------------- the rule, on one reading


@pytest.mark.parametrize("earned", [standing(), standing(wrong_sure=False, blank=False)])
def test_a_reason_not_trusted_leaves_its_answers_waiting_exactly_as_before(earned):
    """Must hold 1: no standing yet, or one below the gate: the same status and the same sentence as ADR 0029's."""
    for read, status, code in ((boxed(), "wrong", "wrong_sure"), (BLANK, "blank", "blank")):
        got, codes, _, now = marking.mark_read(SPEC, KEY, read, reasons=earned)
        assert (got, codes, now["why"], now["reason"]) == ("needs_teacher", [], marking.HELD[status], code)
        assert now["guess"] == read["child_answer"]
        assert {**now, "reason": None} == {**marking.mark_read(SPEC, KEY, read)[3], "reason": None}, (
            "as with no rule"
        )


def test_a_trusted_reason_settles_its_answers_as_code_marks_them():
    """Must hold 2 and 5: a wrong stays wrong and a blank blank, with no reason to wait; working shown is kept."""
    earned = standing(wrong_sure=True, blank=True)
    status, _, working, now = marking.mark_read(SPEC, KEY, boxed(working_shown="partial"), reasons=earned)
    assert (status, working, now["why"], now["guess"], now["reason"]) == (
        "wrong",
        "partial",
        "",
        "",
        "wrong_sure",
    )
    status, _, working, now = marking.mark_read(SPEC, KEY, boxed(), reasons=earned)
    assert (status, working) == ("wrong", "none"), "wrong, and wrong with working, are two signals"
    status, _, _, now = marking.mark_read(SPEC, KEY, BLANK, reasons=earned)
    assert (status, now["why"], now["reason"]) == ("blank", "", "blank")


def test_a_mistake_code_names_is_named_on_a_wrong_answer_settled_alone():
    key = {**KEY, "misconceptions": {"NO_REGROUP": 45}}
    assert marking.mark_read(SPEC, key, boxed(), reasons=standing(wrong_sure=True))[:2] == (
        "wrong",
        ["NO_REGROUP"],
    )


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
    earned = standing(right=True, wrong_sure=True, wrong=True, blank=True)
    status, codes, working, now = marking.mark_read(SPEC, KEY, read, gate, spot=spot, reasons=earned)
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
    assert reasons.trust(conn)["sure"] == 90, "read from its row each time"


def test_a_reasons_standing_is_its_newest_checks_counted_from_the_rows(conn, window_of_three):  # noqa: F811
    """Must hold 7 and 4: kept is the person's reading equal to the reader's; trust is a full window at the gate, and
    newer checks that fall below it take the trust away. The window and the gate are their rows, read each time."""
    checks(conn, 2)
    checks(conn, 1, typed="4 5", minutes=2)  # the same reading, as `profiles._norm` reads it
    assert reasons.standing(conn, SURE)["wrong_sure"] == {"n": 3, "kept": 3, "trusted": True}
    checks(conn, 1, typed="46", minutes=3)  # the person changed the reading: 2 of the newest 3
    assert reasons.standing(conn, SURE)["wrong_sure"] == {"n": 3, "kept": 2, "trusted": False}
    settings.put(conn, "marking.reason_gate", 0.6)
    assert reasons.standing(conn, SURE)["wrong_sure"] == {"n": 3, "kept": 2, "trusted": True}
    settings.put(conn, "marking.reason_gate", 0.98)
    settings.put(conn, "marking.reason_window", 2)
    assert reasons.standing(conn, SURE)["wrong_sure"] == {"n": 2, "kept": 1, "trusted": False}
    checks(conn, 2, minutes=4)
    assert reasons.standing(conn, SURE)["wrong_sure"] == {"n": 2, "kept": 2, "trusted": True}, "earned again"


def test_fewer_checks_than_the_window_is_not_trust(conn):  # noqa: F811
    settings.put(conn, "marking.reason_window", 100000)
    checks(conn, 3)
    assert reasons.standing(conn, SURE)["wrong_sure"]["trusted"] is False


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
    assert reasons.standing(conn, SURE)["wrong_sure"] == {"n": 3, "kept": 1, "trusted": False}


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
    for read in (boxed("35"), doubt("under the confidence floor", "45", boxes=2, inked=2)):
        judge(it, read)
    assert reads["standing"] == 0, "a right answer and a doubt ask nothing of the reasons"
    for read in (boxed(), BLANK, boxed("46"), boxed(confidence=90.0), BLANK):
        judge(it, read)
    assert reads["standing"] == 1, "five wrong and blank readings of one paper: one read"


def test_marking_again_reads_the_standing_once(conn, reads, monkeypatch):  # noqa: F811
    monkeypatch.setattr(marking, "spot_rate", lambda _: 0)
    waiting = [waits(conn) for _ in range(3)]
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
    """200 older checks are never read once the newest hold a window of each reason; a reading marking left its
    reason on is not marked again to find it."""
    settings.put(conn, "marking.reason_window", 3)
    for old in range(40):
        checks(conn, 5, minutes=-1 - old)
    held_blank = {**BLANK, "why": marking.HELD["blank"], "guess": ""}
    checks(conn, 3, minutes=1, read=boxed(confidence=90.0, why=marking.HELD["wrong"], guess="45"))
    checks(conn, 3, typed="", minutes=2, read=held_blank)
    checks(conn, 3, minutes=3)
    reads["rows"] = 0
    full = {"n": 3, "kept": 3, "trusted": True}
    assert reasons.standing(conn, SURE) == {"wrong_sure": full, "wrong": full, "blank": full}
    assert reads["rows"] == 9, "a window of each reason it settles by, and none of the 200 older checks"
    checks(conn, 3, minutes=4, read=boxed(why=marking.HELD["wrong"], guess="45", reason="wrong"))
    checks(conn, 3, typed="", minutes=5, read={**held_blank, "reason": "blank"})
    checks(conn, 3, minutes=6, read=boxed(why=marking.HELD["wrong"], guess="45", reason="wrong_sure"))
    reads["rows"] = 0
    assert reasons.standing(conn, SURE) == {"wrong_sure": full, "wrong": full, "blank": full}
    assert reads["rows"] == 0, "each reading says its reason: nothing is marked to find it"


def by_the_view(conn):  # noqa: F811
    """The standing counted from `answer_checked` itself, every row of it: what `reasons.standing` must agree with."""
    by = {c: [] for c in reasons.ACTS}
    for r in conn.execute(
        "select a.label, r.raw_read, i.spec, i.responses, result_response(i.responses, r.rid) as response"
        " from answer_checked a join item_result r on r.id = a.item_result_id join item i on i.id = r.item_id"
        " order by a.read_at desc, a.item_key desc, a.item_result_id desc"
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
    wrong, blank = marking.HELD["wrong"], marking.HELD["blank"]
    paper = a_read_paper(
        conn,
        [
            {"status": "needs_teacher", "read": "45", "typed": "45", "why": wrong},  # kept
            {"status": "needs_teacher", "read": "45", "typed": "46", "why": wrong},  # changed
            {"status": "needs_teacher", "read": "45", "typed": "45", "why": wrong},  # then judged: no reading
            {
                "status": "wrong",
                "read": "45",
                "state": "confirmed",
                "why": wrong,
            },  # signed off after it waited: kept
            {"status": "wrong", "read": "45", "state": "confirmed", "why": ""},  # signed off unseen: no check
            {
                "status": "needs_teacher",
                "read": "",
                "typed": "7",
                "why": blank,
            },  # a blank the person read a 7 in
            {"status": "blank", "read": "", "state": "confirmed", "why": blank},
            {
                "status": "needs_teacher",
                "read": "35",
                "typed": "35",
                "why": WAITED["correct"],
            },  # read as right
            {"status": "unreadable", "read": "", "typed": "45", "why": "under the confidence floor"},
        ],
    )
    conn.execute(
        "update capture set created_at = now() + interval '5 minutes' where id = %s", (paper["capture"],)
    )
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
    got = reasons.standing(conn, SURE)
    assert got == by_the_view(conn)
    assert got["wrong"] == {"n": 3, "kept": 2, "trusted": False}
    assert (got["blank"]["n"], got["blank"]["kept"]) == (2, 1)


def test_a_reason_short_of_its_window_is_not_trusted_and_the_read_ends(conn):  # noqa: F811
    settings.put(conn, "marking.reason_window", 100000)
    checks(conn, 3)
    got = reasons.standing(conn, SURE)
    assert set(got) == set(reasons.ACTS) and not any(s["trusted"] for s in got.values())
