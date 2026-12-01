"""W2/N7 — a child's copy is changed, approved, printed or given by one person at a time.

One order everywhere, so that two people wait for each other and never block each other: the children first, in id order
(as `maker.make` locks them), then the copies, in id order. Printing and giving lock the copies alone; changing and
approving lock both, from the check to the commit. Whoever waited then reads the copy as it now stands.
"""


def newer(conn, qr: str) -> str | None:
    """The code an edit replaced this paper with, following every later edit; None for a paper never edited."""
    now = None
    while row := conn.execute(
        "select n.qr_code from sheet_instance s join sheet_instance n on n.id = s.replaced_by where s.qr_code = %s",
        (now or qr,),
    ).fetchone():
        now = row["qr_code"]
    return now


def to_change(conn, qrs: list[str]) -> None:
    """Held to the end of the transaction: the children of these copies, then the copies. A scan being read is not held
    up by the child (`no key`), and waits only for its own copy."""
    conn.execute(
        "select c.id from child c where c.id in (select child_id from sheet_instance where qr_code = any(%s))"
        " order by c.id for no key update of c",
        (list(qrs),),
    )
    conn.execute("select id from sheet_instance where qr_code = any(%s) order by id for update", (list(qrs),))


def to_leave(conn, qrs: list[str]) -> list[dict]:
    """Held to the end of the transaction: these copies, about to be printed or given. Refused, in words, for a copy
    replaced meanwhile. → each copy's code and status, as it now stands."""
    rows = conn.execute(
        "select qr_code as qr, print_status from sheet_instance where qr_code = any(%s) order by id"
        " for no key update",
        (list(qrs),),
    ).fetchall()
    for r in rows:
        if r["print_status"] == "void" and (now := newer(conn, r["qr"])):
            raise ValueError(f"{r['qr']} was changed since: use {now}. Read the page again.")
    return rows


def unseen_by(conn, qrs: list[str]) -> None:
    """These copies' approvals are taken back (called before they are): what an approval recorded as given (`shelf.seen_by`,
    the same moment) was given to no one, unless the copy already left the screen. A question given before, or on another copy
    of the child's that stands, still counts."""
    conn.execute(
        "with back as (select si.id, si.child_id, si.approved_at, t.item_ids from sheet_instance si"
        " join sheet_template t on t.id = si.sheet_template_id where si.qr_code = any(%s) and not exists (select 1"
        " from flow_run f where f.flow in ('printed', 'given') and f.request -> 'qrs' ? si.qr_code))"
        " delete from item_exposure x using back where x.child_id = back.child_id"
        " and x.created_at = back.approved_at and x.item_id = any(back.item_ids)"
        " and not exists (select 1 from sheet_instance si join sheet_template t on t.id = si.sheet_template_id"
        " where si.child_id = x.child_id and si.print_status = 'printed' and x.item_id = any(t.item_ids)"
        " and si.id not in (select id from back))",
        (qrs,),
    )


def away(section: str | None, now: str | None, active: bool | None) -> str:
    """Why a copy of this class is no longer its child's to change, in words; "" while they are in it."""
    if not active:
        return "This child has left the school."
    if section and now != section:
        return f"This child is not in {section} now."
    return ""
