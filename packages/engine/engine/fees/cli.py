"""`engine fees …`: the fee account's doors (ADR 0144). Each prints counts only, never a name or a child's amount."""

from pathlib import Path

import typer

from engine.core import db
from engine.fees import charges, check, ledger, tally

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
