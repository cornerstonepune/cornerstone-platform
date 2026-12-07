"""The School-OS wings' command lines (ADR 0142 rule 6): `engine family …`, `engine fees …` and `engine desk …`, each
the wing's own. Registered here, apart from engine/cli.py, which is at its ceiling."""

import typer

from engine.desk.cli import desk_app
from engine.family.cli import family_app
from engine.fees.cli import fees_app


def register(app: typer.Typer) -> None:
    app.add_typer(family_app, name="family")
    app.add_typer(fees_app, name="fees")
    app.add_typer(desk_app, name="desk")
