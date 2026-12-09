"""`engine curriculum goal`: the slice `curriculum-maths` sentences, checked (ADR 0195)."""

import typer

from engine.core import db
from engine.curriculum import goal


def register(app: typer.Typer) -> None:
    """Adds `goal` to the `engine curriculum` commands."""

    @app.command("goal")
    def goal_(
        name: str = typer.Argument(..., help=f"One of: {', '.join(goal.NAMES)}"),
        live: bool = typer.Option(False, "--live", help=f"Read the live database ({goal.LIVE_ENV})"),
        url: str | None = typer.Option(None, "--db", help="Read this database instead of DATABASE_URL"),
    ) -> None:
        """One sentence of slice curriculum-maths, checked: prints PASS or FAIL with counts; exit 1 on FAIL."""
        if name not in goal.CHECKS:
            typer.echo(f"unknown goal {name}: one of {', '.join(goal.NAMES)}", err=True)
            raise typer.Exit(2)
        with db.connect(goal.url(live, url)) as conn:
            ok, line = goal.run(conn, name)
        typer.echo(line)
        if not ok:
            raise typer.Exit(1)
