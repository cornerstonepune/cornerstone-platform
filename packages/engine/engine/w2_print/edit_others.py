"""W2/N7 — after one child's copy is edited (`edit_paper`), the same change offered to the other copies of one paper
for all, and applied to those an educator ticks, all or none (ADR 0131).

The change is the edit's own history row, never sent by the browser. Copies are one paper for all when, each walked
back through `replaced_by` to its first copy, those first copies held the same questions in the same order, with the
same kind, class and week. Every copy changed gets its own code and its own history row naming the edit it follows.
"""

from contextlib import nullcontext

from playwright.sync_api import sync_playwright

from engine.core import settings
from engine.w2_print import edit_paper, hold
from engine.w2_print.edit_paper import _edit, _given_days, _paper, limits, questions, state

# every copy of the same kind, class and week drawn for a child, with its first copy's questions and the code it replaced
_COPIES = (
    "with recursive back as ("
    "  select si.id as leaf, si.id, si.sheet_template_id, 0 as depth from sheet_instance si, sheet_instance me"
    "  where me.id = %s and si.tenant_id = me.tenant_id and si.kind = me.kind and si.child_id is not null"
    "  and si.section is not distinct from me.section and si.week is not distinct from me.week"
    " union all"
    "  select b.leaf, o.id, o.sheet_template_id, b.depth + 1 from back b join sheet_instance o on o.replaced_by = b.id)"
    " select si.id, si.qr_code as qr, si.child_id, si.print_status, si.approved_by, si.created_at, t.item_ids,"
    f" (si.created_at at time zone {settings.ZONE_SQL})::date as made_on, c.roll_no, c.section as class_now, c.active, si.section, f.item_ids as first_ids, b.depth,"
    " (select o.qr_code from sheet_instance o where o.replaced_by = si.id) as was"
    " from back b join sheet_template f on f.id = b.sheet_template_id"
    " join sheet_instance si on si.id = b.leaf join sheet_template t on t.id = si.sheet_template_id"
    " left join child_now c on c.id = si.child_id"
    " where t.source = 'focus' and not exists (select 1 from sheet_instance o where o.replaced_by = b.id)"
    " order by roll_order(c.roll_no), c.roll_no, si.created_at desc, si.id"
)


def _change(conn, p: dict) -> dict:
    """What the edit that made this copy changed, from its own history row."""
    edit = edit_paper.edit_of(conn, p)
    if edit is None:
        raise LookupError(f"no change made {p['qr']}")
    said = edit["after"]
    return {
        "removed": said["removed"],
        "added": said["added"],
        "at": said["at_position"],
        "withdrew_approval": said["withdrew_approval"],
        "uncovered": edit_paper.uncovered(conn, edit["before"], p["item_ids"]),
    }


def _why(conn, c: dict, change: dict, newest: dict, drawable: bool, low: int, high: int) -> str:
    """Why this copy cannot take the change, in the educator's words; "" when it can."""
    if printed := edit_paper.printed_why(conn, c):
        return printed
    if newest["qr"] != c["qr"]:
        return f"Changed since: use {newest['qr']}."
    if moved := hold.away(c["section"], c["class_now"], c["active"]):
        return moved
    held = {str(i) for i in c["item_ids"]}
    if not held.issuperset(change["removed"]):
        return "No longer holds a question removed."
    if held & set(change["added"]):
        return "Already holds the question added."
    n = len(c["item_ids"]) - len(change["removed"]) + len(change["added"])
    if n < low:
        return f"Would fall below the fewest ({low})."
    if n > high:
        return f"Would pass the most ({high})."
    return "" if drawable else "That question is no longer used."


def _copies(conn, qr: str) -> tuple[dict, list[dict]]:
    """The change, and every other child's copy of this paper for all, void ones too, each with its newest (`newest`)."""
    p = _paper(conn, qr)
    change = _change(conn, p)
    rows = conn.execute(_COPIES, (p["id"],)).fetchall()
    first = next(r["first_ids"] for r in rows if r["qr"] == qr)
    group = [r for r in rows if r["first_ids"] == first and r["child_id"] != p["child_id"]]
    # a home assessment made again is the week's (`focus_paper.approved`), whatever paper it is of
    whole = rows if p["kind"] == "focus" else group
    for c in group:
        mine = [r for r in whole if r["child_id"] == c["child_id"] and r["print_status"] != "void"]
        c["newest"] = max(mine, key=lambda r: r["created_at"], default=c)
    return change, group


def others(conn, qr: str) -> dict:
    """The change the edit that made `qr` was, and each other child's copy of the same paper for all, in roll order:
    whether it can take the same change and, if not, why. `was`: the code it replaced when it already took it."""
    change, group = _copies(conn, qr)
    low, high = limits(conn)
    drawable = not change["added"] or _drawable(conn, change["added"])
    follows = {r["qr"]: r for r in _follows(conn, qr, [c["was"] for c in group if c["was"]])}
    copies = {}
    for c in group:
        if c["print_status"] == "void" or c["child_id"] in copies:
            continue  # one a child: the newest not void, which the order puts first
        why = _why(conn, c, change, c["newest"], drawable, low, high)
        days = _given_days(conn, c["child_id"], change["added"])
        took = follows.get(c["qr"])
        copies[c["child_id"]] = {
            "qr": c["qr"],
            "child_id": str(c["child_id"]),
            "roll_no": c["roll_no"],
            "can": not why,
            "why": why,
            "given_days": next(iter(days.values()), None),
            "approved": c["approved_by"] is not None,
            "state": state(conn, c)[0],
            "changed_on": c["made_on"].isoformat() if c["depth"] else None,
            "was": c["was"] if took else None,
            "withdrew_approval": bool(took and took["withdrew"]),
        }
    return {
        "change": {**change, "questions": questions(conn, [*change["removed"], *change["added"]])},
        "copies": list(copies.values()),
        "exposure_days": settings.exposure_days(conn),
    }


def _follows(conn, qr: str, qrs: list[str]) -> list[dict]:
    """Of these codes, those already replaced by a copy that took the change that made `qr`: `was`, and the copy's `qr`."""
    return conn.execute(
        "select row_id as was, after ->> 'qr' as qr, (after ->> 'withdrew_approval')::boolean as withdrew"
        " from change_log where table_name = 'sheet_instance' and op = 'edit_paper' and row_id = any(%s)"
        " and after ->> 'follows' = %s",
        (qrs, qr),
    ).fetchall()


def _drawable(conn, ids: list[str]) -> bool:
    """Whether a paper may draw every one of these now."""
    return not conn.execute(
        "select 1 from unnest(%s::uuid[]) as x(id) where not exists (select 1 from drawable_item d where d.id = x.id)",
        (ids,),
    ).fetchone()


def apply_to_others(conn, qr: str, qrs: list[str], by: str) -> dict:
    """`by` makes the change that made `qr` on each of these copies: all of them, or none (one transaction). A changed
    copy waits for approval, and each is approved by itself. A copy that already took it (asked twice, the first answer
    slow) is not changed again and is told as made."""
    if not by.strip():
        raise ValueError("an edit is made in a person's name")
    hold.to_change(conn, qrs)
    busy = set(hold.in_use(conn, qrs))
    change, group = _copies(conn, qr)
    mine = {c["qr"]: c for c in group}
    strangers = [q for q in qrs if q not in mine]
    if strangers or not qrs:
        raise LookupError(f"{', '.join(strangers) or 'nothing'} is not a copy of this paper for all")
    took = {r["was"]: r for r in _follows(conn, qr, qrs)}
    named = [c for c in group if c["qr"] in set(qrs)]
    chosen = [c for c in named if c["qr"] not in took]
    low, high = limits(conn)
    drawable = not change["added"] or _drawable(conn, change["added"])
    cannot = [
        (c["roll_no"], why)
        for c in chosen
        if (
            why := hold.IN_USE if c["qr"] in busy else _why(conn, c, change, c["newest"], drawable, low, high)
        )
    ]
    if cannot:
        raise ValueError("; ".join(f"roll {roll}: {why}" for roll, why in cannot))
    made = {was: {"was": was, "qr": r["qr"], "withdrew_approval": r["withdrew"]} for was, r in took.items()}
    with sync_playwright() if chosen else nullcontext() as pw:
        for c in chosen:
            ids = [str(i) for i in c["item_ids"] if str(i) not in set(change["removed"])]
            at = None
            if change["added"]:  # at the same number; on a copy shorter than that, at the end
                at = min(change["at"], len(ids) + 1)
                ids[at - 1 : at - 1] = change["added"]
            try:
                out = _edit(conn, c["qr"], by, ids, change["removed"], change["added"], at, follows=qr, pw=pw)
            except (PermissionError, ValueError) as e:
                raise ValueError(f"roll {c['roll_no']}: {e}") from e
            made[c["qr"]] = {k: out[k] for k in ("was", "qr", "withdrew_approval")}
    return {"made": [{**made[c["qr"]], "roll_no": c["roll_no"]} for c in named]}
