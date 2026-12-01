"""W2/N7 — a child's copy is changed, approved, printed or given by one person at a time.

A lock named after each copy's code (advisory), never the copy's own row: reading a file of scans is one long transaction
that updates the row of every copy it meets (`legacy.import_scan`), and whoever waited on that row, or had it waited on,
could end the whole reading. One order everywhere, so that two people wait for each other and never block each other: the
children first, in id order (as `maker.make` locks them), then the copies' names. Printing and giving lock the names
alone; changing and approving lock both, from the check to the commit. Whoever waited then reads the copy as it stands.
"""

WAIT = "15s"
IN_USE = "It is in use now (its scan may be being read): try again in a few minutes."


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


def _names(conn, qrs: list[str]) -> None:
    conn.execute(
        "select pg_advisory_xact_lock(hashtext('sheet_instance'), h) from (select distinct hashtext(q) as h"
        " from unnest(%s::text[]) q order by 1) x",
        (list(qrs),),
    )


def to_change(conn, qrs: list[str]) -> None:
    """Held to the end of the transaction: the children of these copies, then the copies."""
    _waits_at_most(conn)
    conn.execute(
        "select c.id from child c where c.id in (select child_id from sheet_instance where qr_code = any(%s))"
        " order by c.id for no key update of c",
        (list(qrs),),
    )
    _names(conn, qrs)


def in_use(conn, qrs: list[str]) -> list[str]:
    """Of these copies, about to be replaced, those a scan being read (or anyone else) has hold of now: never waited for.
    The rest are this transaction's: a scan that meets one waits for it, then finds it replaced."""
    free = conn.execute(
        "select qr_code as qr from sheet_instance where qr_code = any(%s) order by id for update skip locked",
        (list(qrs),),
    ).fetchall()
    return [q for q in qrs if q not in {r["qr"] for r in free}]


def to_leave(conn, qrs: list[str]) -> list[dict]:
    """Held to the end of the transaction: these copies, about to be printed or given. Refused, in words, for a copy
    replaced meanwhile. → each copy's code and status, as it now stands."""
    _waits_at_most(conn)
    _names(conn, qrs)
    rows = conn.execute(
        "select qr_code as qr, print_status from sheet_instance where qr_code = any(%s) order by id",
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
