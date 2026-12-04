"""W3/N9 — what each reason for holding an answer has earned (ADR 0137): of the newest answers a person checked that
waited for it, how many the person kept the reader's reading of. Counted from the rows when a wrong or a blank asks,
never kept; read from the checks themselves, newest first, and no further back than `marking.reason_lookback`."""

from functools import cache
from math import inf

from engine.core import settings
from engine.w3_read import marking, profiles

# the reasons `marking.mark_read` settles by; no other standing is read here
ACTS = ("wrong_sure", "wrong", "blank")
# what marking found, by the reason it left on the reading
_FOUND = {"wrong_sure": "wrong", "wrong": "wrong", "blank": "blank"}
_ROWS = [f"marking.reason_{k}" for k in ("gate", "window", "confident", "lookback")]

# The newest %(n)s checks, newest first by when the person checked: when the reading was typed (its answer's latest
# `read_correction`; a judgement is no reading), or when a wrong or a blank that waited was signed off with nothing
# typed. They are rows of `answer_checked`, read from `read_correction` and not through the view, which opens every
# answer's reading to find its own. `tests/test_reason_trust.py` holds the two to the same standing.
_CHECKED = (
    "with typed as (select rc.item_result_id as id, rc.human_read, rc.judged, rc.created_at as at, true as typed"
    "   from (select * from read_correction order by created_at desc limit %(n)s) rc"
    "   where not exists (select 1 from read_correction later where later.item_result_id = rc.item_result_id"
    "     and later.created_at > rc.created_at)),"
    " signed as (select r.id, null::text as human_read, null::text as judged, r.confirmed_at as at, false as typed"
    "   from item_result r"
    "   where r.state = 'confirmed' and r.status in ('wrong', 'blank')"
    "     and not exists (select 1 from read_correction rc where rc.item_result_id = r.id)"
    "   order by r.confirmed_at desc nulls last limit %(n)s)"
    " select k.typed, k.human_read, r.raw_read, i.spec, i.responses, result_response(i.responses, r.rid) as response"
    " from (select * from typed where judged is null union all select * from signed) k"
    " join item_result r on r.id = k.id join item i on i.id = r.item_id"
    " join capture c on c.id = r.capture_id join sheet_instance si on si.id = c.sheet_instance_id"
    " join sheet_template t on t.id = si.sheet_template_id"
    " where c.superseded_by is null order by k.at desc nulls last, r.id desc limit %(n)s"
)


def standing(conn):
    """{reason: {"n", "kept", "trusted"}} for each of `ACTS`: of its newest `marking.reason_window` answers a person
    checked, how many the person kept the reader's reading of, and whether that is trust: a full window at
    `marking.reason_gate`. Newest is by when the person checked, not by when the paper was read, and only the newest
    `marking.reason_lookback` checks of any reason are looked at: a reason that cannot fill its window among them is
    not trusted. A reading is wrong or blank by the reason marking left on it, else as marking marks it; whether a
    wrong one is `wrong_sure` is worked out from what the reader recorded against today's `marking.reason_confident`.
    If any of the four rows is missing nothing is read and nobody is trusted."""
    by = {c: {"n": 0, "kept": 0} for c in ACTS}
    rule = settings.many(conn, _ROWS)
    if len(rule) < len(_ROWS):
        return {c: {**s, "trusted": False} for c, s in by.items()}
    gate, size, sure, back = (float(rule[key]) for key in _ROWS)
    # shortcut: every school's checks count together, as `profiles.kind_trust` reads them; split by tenant with a second school
    with conn.cursor(name="reason_standing") as rows:
        for r in rows.execute(_CHECKED, {"n": int(back)}):
            raw = marking._read(r)
            if not (r["typed"] or raw.get("why")):
                continue  # signed off with its paper and never shown to a person: no check (`answer_checked`)
            if "reason" in raw:
                found = _FOUND.get(raw["reason"])
            else:
                found = marking.mark(r["spec"], marking.response_of(r), raw)[0]
            s = by.get(profiles.reason(raw, found, sure) or "")
            if s and s["n"] < size:
                said = raw.get("child_answer") if r["human_read"] is None else r["human_read"]
                s["n"] += 1
                s["kept"] += profiles._norm(said) == profiles._norm(raw.get("child_answer"))
                if all(s["n"] >= size for s in by.values()):
                    break
    return {c: {**s, "trusted": 0 < size <= s["n"] and s["kept"] / size >= gate} for c, s in by.items()}


def trust(conn):
    """What `marking.mark_read` is handed: {"sure": `marking.reason_confident`, "trusted": reason → whether it is}.
    The standing is read at the first wrong or blank that asks and once for the caller's whole pass (`marking.verdicts`,
    `again.remark`): a paper of right answers, or a pass with nothing to mark, reads none."""
    read = cache(lambda: standing(conn))
    sure = settings.threshold(conn, "marking.reason_confident", inf)
    return {"sure": sure, "trusted": lambda code: code in ACTS and read()[code]["trusted"]}
