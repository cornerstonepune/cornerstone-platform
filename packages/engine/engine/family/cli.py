"""`engine family import` and `engine family check`: the family record's two doors (ADR 0143)."""

from pathlib import Path

import typer

from engine.core import db
from engine.family import check, importer, tidy

family_app = typer.Typer(help="The family record (School-OS Core)", no_args_is_help=True)


@family_app.command("import")
def import_(
    path: Path = typer.Argument(
        ..., exists=True, dir_okay=False, help="The children file (CSV), outside the repository"
    ),
    dry_run: bool = typer.Option(False, "--dry-run", help="Read and count, write nothing"),
    full: bool = typer.Option(
        False, "--full", help="The file is the whole school: list children it leaves out"
    ),
    by: str = typer.Option("engine family import", "--by", help="Who is importing: recorded on every row"),
) -> None:
    """Families, parents, children and their programmes from the children file. Prints counts and row numbers only."""
    with db.connect() as conn:
        c = importer.load(conn, path, by=by, dry_run=dry_run, full=full)
    for k, v in c.items():
        typer.echo(f"  {k}: {v}")
    if dry_run:
        typer.echo("  dry run: nothing was written")


@family_app.command("tidy")
def tidy_(
    apply: bool = typer.Option(False, "--apply", help="Write it; without this, count and write nothing"),
    by: str = typer.Option("engine family tidy", "--by", help="Who is tidying: recorded on every row"),
) -> None:
    """Make the record the one list: daycare children, classes, enrolment, grade agreement, junk. Counts only."""
    with db.connect() as conn:
        c = tidy.run(conn, by=by, apply=apply)
    for k, v in c.items():
        shown = (
            ", ".join(v)
            if isinstance(v, list)
            else ", ".join(f"{a} {n}" for a, n in v.items())
            if isinstance(v, dict)
            else v
        )
        typer.echo(f"  {k}: {shown}")
    if not apply:
        typer.echo("  dry run: nothing was written")


@family_app.command("check")
def check_(
    name: str = typer.Argument(..., help=f"One of: {', '.join(check.NAMES)}"),
    live: bool = typer.Option(False, "--live", help=f"Read the live database ({check.LIVE_ENV})"),
    url: str | None = typer.Option(None, "--db", help="Read this database instead of DATABASE_URL"),
) -> None:
    """One sentence of slice family-record, checked: prints PASS or FAIL with counts; exit 1 on FAIL."""
    with db.connect(check.url(live, url)) as conn:
        ok, line = check.run(conn, name)
    typer.echo(line)
    if not ok:
        raise typer.Exit(1)
