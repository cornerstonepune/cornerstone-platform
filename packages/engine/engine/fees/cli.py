"""`engine fees …`: the fee account's doors (ADR 0144). Each prints counts only, never a name or a child's amount."""

from datetime import date
from pathlib import Path

import typer

from engine.core import db, settings
from engine.fees import care, carry, carry_paid, charges, check, ledger, receipts, remind, tally

fees_app = typer.Typer(help="The fee account (School-OS School wing)", no_args_is_help=True)
BY = typer.Option("engine fees", "--by", help="Who is running it: recorded on every row")


def _echo(counts: dict, dry_run: bool = False) -> None:
    for k, v in counts.items():
        typer.echo(f"  {k}: {v}")
    if dry_run:
        typer.echo("  dry run: nothing was written")


@fees_app.command("raise")
def raise_(
    year: str = typer.Argument(..., help="The school year, as its label: 2027-28"),
    dry_run: bool = typer.Option(False, "--dry-run", help="Work out and count, write nothing"),
    by: str = BY,
) -> None:
    """Every enrolled child's charges for the year, with the sibling benefit. A second run adds nothing."""
    with db.connect() as conn:
        _echo(dict(charges.raise_year(conn, year, by=by, dry_run=dry_run)), dry_run)


@fees_app.command("pay-in-full")
def pay_in_full(
    year: str = typer.Argument(..., help="The school year, as its label: 2027-28"),
    dry_run: bool = typer.Option(False, "--dry-run", help="Work out and count, write nothing"),
    by: str = BY,
) -> None:
    """The pay-in-full benefit for every family that paid the whole year by the 1st instalment's date."""
    with db.connect() as conn:
        _echo(dict(ledger.pay_in_full(conn, year, by=by, dry_run=dry_run)), dry_run)


@fees_app.command("statement")
def statement(
    path: Path = typer.Argument(
        ..., exists=True, dir_okay=False, help="A bank statement (CSV), outside the repository"
    ),
    by: str = BY,
) -> None:
    """Load a bank statement's money-in lines and propose the payment each one is (SO-bank-tally does the same)."""
    with db.connect() as conn:
        _echo(dict(tally.load(conn, path.name, path.read_text(encoding="utf-8-sig"), by=by)))


@fees_app.command("check")
def check_(
    name: str = typer.Argument(..., help=f"One of: {', '.join(check.NAMES)}"),
    live: bool = typer.Option(False, "--live", help=f"Read the live database ({check.LIVE_ENV})"),
    url: str | None = typer.Option(None, "--db", help="Read this database instead of DATABASE_URL"),
) -> None:
    """One sentence of slice fee-account, checked: prints PASS or FAIL with counts; exit 1 on FAIL."""
    with db.connect(check.url(live, url)) as conn:
        ok, line = check.run(conn, name)
    typer.echo(line)
    if not ok:
        raise typer.Exit(1)


def _day(text: str) -> date:
    return date.fromisoformat(text)


@fees_app.command("carry")
def carry_(
    path: Path = typer.Argument(
        ..., exists=True, dir_okay=False, help="The checked dues list (CSV), outside the repository"
    ),
    year: str = typer.Option("2026-27", "--year", help="The copied year, as its label"),
    token_due: str = typer.Option(
        ..., "--token-due", help="Due date of the seat token and one-time fee (YYYY-MM-DD)"
    ),
    first_due: str = typer.Option(..., "--first-due", help="Due date of the 1st instalment (YYYY-MM-DD)"),
    second_due: str = typer.Option(..., "--second-due", help="Due date of the 2nd instalment (YYYY-MM-DD)"),
    transport_due: str = typer.Option(
        ..., "--transport-due", help="Due date of pending transport (YYYY-MM-DD)"
    ),
    load: bool = typer.Option(False, "--load", help="Write; without it this is a dry run"),
    by: str = BY,
) -> None:
    """A year's balances from the office's sheet, as what is still owed (ADR 0158). A dry run unless --load. Prints
    counts and the sheet rows refused, never a name."""
    due = carry.Due(_day(token_due), _day(first_due), _day(second_due), _day(transport_due))
    rows, refused = carry.read(path.read_text(encoding="utf-8-sig"))
    with db.connect() as conn:
        counts, more = carry.carry(conn, rows, year, due, by=by, dry_run=not load)
    counts["refused"] += len(refused)  # the rows read() refused, before any database read
    _echo(dict(counts), not load)
    for sheet_row, reason in sorted(refused + more):
        typer.echo(f"  refused: sheet row {sheet_row}: {reason}")


@fees_app.command("carry-paid")
def carry_paid_(
    path: Path = typer.Argument(
        ...,
        exists=True,
        dir_okay=False,
        help="The paid cells of the fee tracker (CSV), outside the repository",
    ),
    year: str = typer.Option("2026-27", "--year", help="The copied year, as its label"),
    due: str = typer.Option(
        ...,
        "--due",
        help="Date of the brought-forward lines and payment: the year's start, 2026-06-01 (ADR 0177)",
    ),
    load: bool = typer.Option(False, "--load", help="Write; without it this is a dry run"),
    by: str = BY,
) -> None:
    """A year's paid cells from the office's sheet, as charges and one brought-forward payment per family (ADR 0177). A
    dry run unless --load. Prints counts and the sheet rows refused, never a name."""
    rows, refused = carry_paid.read(path.read_text(encoding="utf-8-sig"))
    with db.connect() as conn:
        counts, more = carry_paid.carry_paid(conn, rows, year, _day(due), by=by, dry_run=not load)
    counts["refused"] += len(refused)
    _echo(dict(counts), not load)
    for sheet_row, reason in sorted(refused + more):
        typer.echo(f"  sheet row {sheet_row}: {reason}")


@fees_app.command("receipts-earlier")
def receipts_earlier_(
    write: bool = typer.Option(False, "--write", help="Issue them; without it this is a dry run"),
    by: str = BY,
) -> None:
    """Receipts for the payments made before receipts began (ADR 0252): the fee sheet's brought-forward payments and
    older transfers, in their own series (CS/26-27/E0001). A dry run unless --write. Counts only, never a name; a
    payment that cannot have one is listed by id and skipped. A second run adds only new ones."""
    with db.connect() as conn:
        tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        counts, problems = receipts.earlier(conn, tenant, by, write)
        if write:
            conn.commit()
    _echo(dict(counts), not write)
    for pid, why in problems:
        typer.echo(f"  skipped payment {pid}: {why}")


@fees_app.command("remind")
def remind_(
    out: Path = typer.Option(
        ..., "--out", dir_okay=False, help="The click-list page to write (HTML), outside the repository"
    ),
    by: str = BY,
) -> None:
    """Each family's fee balance due today as a WhatsApp message per parent, written as a click-list page for the
    office's phone (ADR 0158). Sends nothing. Prints counts only."""
    with db.connect() as conn:
        items, counts = remind.reminders(conn, by=by)
        day = settings.school_today(conn)
    out.write_text(remind.click_list(items, day), encoding="utf-8")
    _echo(dict(counts))


@fees_app.command("care")
def care_(month: str = typer.Argument(..., help="The month, as YYYY-MM: 2027-01")) -> None:
    """A month of daycare bookings at the school `db.tenant_slug()` names (`care.month`), as counts: prints
    `  booked: <rows>`, `  paid: <n>`, `  checking: <n>`, `  not paid: <n>`, `  not rebooked: <n>`, one line each, in
    that order. Never a name or a child's amount. A month that does not read as YYYY-MM: the words
    "a month is YYYY-MM, like 2027-01" and exit 2."""
    try:
        first = care.first_of(month)
    except ValueError as no:
        typer.echo(str(no))
        raise typer.Exit(2) from no
    with db.connect() as conn:
        tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        got = care.month(conn, tenant, first)
    pay = [r["payment"] for r in got["rows"]]
    _echo(
        {
            "booked": len(pay),
            "paid": pay.count("Paid"),
            "checking": pay.count("Checking"),
            "not paid": pay.count("Not paid"),
            "not rebooked": len(got["not_rebooked"]),
        }
    )


@fees_app.command("care-carry")
def care_carry_(
    month: str = typer.Argument(..., help="The month, as YYYY-MM: 2027-01"),
    load: bool = typer.Option(False, "--load", help="Book them; without it nothing is kept (a dry run)"),
    by: str = BY,
) -> None:
    """No reply means the same hours (ADR 0173 item 4): books last month's week again for each child with a live
    booking and no version at all in the month, as the office. Prints `  carried: <n>` and `  skipped: <n>` (children who could not be booked); counts only, never a name. A
    month that does not read as YYYY-MM: "a month is YYYY-MM, like 2027-01" and exit 2."""
    try:
        first = care.first_of(month)
    except ValueError as no:
        typer.echo(str(no))
        raise typer.Exit(2) from no
    with db.connect() as conn:
        tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        n, skipped = care.carry(conn, tenant, first, load=load, by=by)
    _echo({"carried": n, "skipped": skipped}, dry_run=not load)


@fees_app.command("month-charges")
def month_charges_(
    month: str = typer.Argument(..., help="The month, as YYYY-MM: 2027-02"),
    load: bool = typer.Option(False, "--load", help="Charge them; without it nothing is kept (a dry run)"),
    by: str = BY,
) -> None:
    """Each after-school club place and each transport place open in the month charged its month once (ADR 0272).
    Prints `  clubs: <n>` and `  transport: <n>`; counts only. A second run adds nothing."""
    try:
        first = care.first_of(month)
    except ValueError as no:
        typer.echo(str(no))
        raise typer.Exit(2) from no
    with db.connect() as conn:
        tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        clubs, buses = care.month_charges(conn, tenant, first, load=load, by=by)
    _echo({"clubs": clubs, "transport": buses}, dry_run=not load)
