"""W2/N7 — a child's copy is changed, approved, printed or given by one person at a time.

One order everywhere, so that two people wait for each other and never block each other: the children first, in id order
(as `maker.make` locks them), then the copies, in id order. Printing and giving lock the copies alone; changing and
approving lock both, from the check to the commit. Whoever waited then reads the copy as it now stands.
"""

WAIT = "15s"


def newer(conn, qr: str) -> str | None:
    """The code an edit replaced this paper with, following every later edit; None for a paper never edited."""
    now = None
    while row := conn.execute(
        "select n.qr_code from sheet_instance s join sheet_instance n on n.id = s.replaced_by where s.qr_code = %s",
        (now or qr,),
    ).fetchone():
        now = row["qr_code"]
    return now


def _waits_at_most(conn) -> None:
    """Whoever waits behind a change being made gives up in words (`api.app`), and lets go of its connection."""
    conn.execute(
        "select set_config('lock_timeout', %s, true) where current_setting('lock_timeout') = '0'", (WAIT,)
    )


def to_change(conn, qrs: list[str]) -> None:
    """Held to the end of the transaction: the children of these copies, then the copies. A scan being read is never
    held up (`no key`): it is one long transaction, and a wait here could cost the whole reading."""
    _waits_at_most(conn)
    conn.execute(
        "select c.id from child c where c.id in (select child_id from sheet_instance where qr_code = any(%s))"
        " order by c.id for no key update of c",
        (list(qrs),),
    )
    conn.execute(
        "select id from sheet_instance where qr_code = any(%s) order by id for no key update", (list(qrs),)
    )


def not_being_scanned(conn, qrs: list[str]) -> None:
    """These copies, already held, are about to be replaced: refused at once, never waited for, while a scan of one is
    being read; a scan that starts later waits for the change and then finds the copy replaced."""
    conn.execute(
        "select id from sheet_instance where qr_code = any(%s) order by id for update nowait", (list(qrs),)
    )


def to_leave(conn, qrs: list[str]) -> list[dict]:
    """Held to the end of the transaction: these copies, about to be printed or given. Refused, in words, for a copy
    replaced meanwhile. → each copy's code and status, as it now stands."""
    _waits_at_most(conn)
    rows = conn.execute(
        "select qr_code as qr, print_status from sheet_instance where qr_code = any(%s) order by id"
        " for no key update",
        (list(qrs),),
    ).fetchall()
    for r in rows:
        if r["print_status"] == "void" and (now := newer(conn, r["qr"])):
            raise ValueError(f"{r['qr']} was changed since: use {now}. Read the page again.")
    return rows


def away(section: str | None, now: str | None, active: bool | None) -> str:
    """Why a copy of this class is no longer its child's to change, in words; "" while they are in it."""
    if not active:
        return "This child has left the school."
    if section and now != section:
        return f"This child is not in {section} now."
    return ""
