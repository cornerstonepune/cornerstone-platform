"""`engine desk …`: the parent desk's doors (ADR 0145). Prints counts only, never a name, a number or a parent's words."""

import typer

from engine.core import db
from engine.desk import check

desk_app = typer.Typer(help="The parent desk (School-OS School wing)", no_args_is_help=True)


@desk_app.command("check")
def check_(
    name: str = typer.Argument(..., help=f"One of: {', '.join(check.NAMES)}"),
    live: bool = typer.Option(False, "--live", help=f"Read the live database ({check.LIVE_ENV})"),
    url: str | None = typer.Option(None, "--db", help="Read this database instead of DATABASE_URL"),
) -> None:
    """One sentence of slice parent-desk, checked: prints PASS or FAIL with counts; exit 1 on FAIL."""
    with db.connect(check.url(live, url)) as conn:
        ok, line = check.run(conn, name)
    typer.echo(line)
    if not ok:
        raise typer.Exit(1)
