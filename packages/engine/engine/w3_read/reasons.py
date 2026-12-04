"""W3/N9 — what each reason for holding an answer has earned (ADR 0137): of the newest answers a person checked that
waited for it, how many the person kept the reader's reading of. Counted from the rows when a wrong or a blank asks,
never kept; read from the checks themselves, newest first, and no further than a window of each reason."""

from functools import cache

from engine.core import settings
from engine.w3_read import marking, profiles

# the reasons `marking.mark_read` settles by; no other standing is read here
ACTS = ("wrong_sure", "wrong", "blank")

# The checks that can be of those reasons, newest first as `kind_trust` orders them: what a person typed the reading
# of, and what was signed off wrong or blank with nothing typed. They are the rows of `answer_checked`, read from
# `read_correction` and not through the view, which opens every answer's reading to find its own (on 13,000 answers:
# the view 58 ms, this 7 ms). `tests/test_reason_trust.py` holds the two to the same standing.
_CHECKED = (
    "with typed as (select distinct on (item_result_id) item_result_id as id, human_read, judged"
    "   from read_correction order by item_result_id, created_at desc),"
    " checked as (select id, human_read, true as typed from typed where judged is null"
    "   union all select r.id, null, false from item_result r"
    "   where r.state = 'confirmed' and r.status in ('wrong', 'blank')"
    "     and not exists (select 1 from read_correction rc where rc.item_result_id = r.id))"
    " select k.typed, k.human_read, r.raw_read, i.spec, i.responses, result_response(i.responses, r.rid) as response"
    " from checked k join item_result r on r.id = k.id join item i on i.id = r.item_id"
    " join capture c on c.id = r.capture_id join sheet_instance si on si.id = c.sheet_instance_id"
    " join sheet_template t on t.id = si.sheet_template_id"
    " where c.superseded_by is null order by c.created_at desc, i.item_key desc, r.id desc"
)


def standing(conn, sure):
    """{reason: {"n", "kept", "trusted"}} for each of `ACTS`: of its newest `marking.reason_window` answers a person
    checked, how many the person kept the reader's reading of, and whether that is trust: a full window at
    `marking.reason_gate`. A reading's reason is the one marking left on it, else worked out as marking does
    (`profiles.reason`), `sure` being `marking.reason_confident`. The rows come a few at a time and the read ends at
    the row that fills the last window."""
    gate = settings.threshold(conn, "marking.reason_gate", 0.98)
    size = int(settings.threshold(conn, "marking.reason_window", 50))
    by = {c: {"n": 0, "kept": 0} for c in ACTS}
    # shortcut: every school's checks count together, as `profiles.kind_trust` reads them; split by tenant with a second school
    with conn.cursor(name="reason_standing") as rows:
        for r in rows.execute(_CHECKED):
            raw = marking._read(r)
            if not (r["typed"] or raw.get("why")):
                continue  # signed off with its paper and never shown to a person: no check (`answer_checked`)
            code = raw.get("reason") or profiles.reason(
                raw, marking.mark(r["spec"], marking.response_of(r), raw)[0], sure
            )
            s = by.get(code or "")
            if s and s["n"] < size:
                said = raw.get("child_answer") if r["human_read"] is None else r["human_read"]
                s["n"] += 1
                s["kept"] += profiles._norm(said) == profiles._norm(raw.get("child_answer"))
                if all(s["n"] >= size for s in by.values()):
                    break
    return {c: {**s, "trusted": s["n"] >= size and s["kept"] / size >= gate} for c, s in by.items()}


def trust(conn):
    """What `marking.mark_read` is handed: {"sure": `marking.reason_confident`, "trusted": reason → whether it is}.
    The standing is read at the first wrong or blank that asks and once for the caller's whole pass (`marking.verdicts`,
    `again.remark`): a paper of right answers, or a pass with nothing to mark, reads none."""
    sure = settings.threshold(conn, "marking.reason_confident", 99)
    read = cache(lambda: standing(conn, sure))
    return {"sure": sure, "trusted": lambda code: code in ACTS and read()[code]["trusted"]}
