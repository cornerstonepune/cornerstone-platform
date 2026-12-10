"""`engine curriculum legacy-levels`: a level for each old paper's question that has none (`w3_read/legacy_levels.py`).
Prints the plan by grade, level and rule, and how often the rules agree with the bank; `--apply` sets the levels."""

from collections import Counter

import typer

from engine.core import db
from engine.w1_bank.k2_upload import curriculum_app
from engine.w3_read import legacy_levels


@curriculum_app.command("legacy-levels")
def legacy_levels_cmd(
    apply: bool = typer.Option(False, "--apply", help="set the levels (marked as an estimate)"),
) -> None:
    """Old papers' questions without a level: the level each would get, and the rules' agreement with the bank."""
    with db.connect() as conn:
        agree = legacy_levels.check(conn)
        for fmt in sorted({f for f, _ in agree}):
            n = agree[(fmt, True)] + agree[(fmt, False)]
            typer.echo(
                f"check {fmt}: {agree[(fmt, True)]} of {n} bank questions (the half not learnt from) get the level they have"
            )
        rows = legacy_levels.plan(conn)
        for (band, level, rule), n in sorted(
            Counter((r["band"], r["level"], r["rule"]) for r in rows).items()
        ):
            typer.echo(f"  band={band}  level={level}  rule={rule}  questions={n}")
        typer.echo(f"{len(rows)} old questions without a level")
        if apply:
            n = legacy_levels.apply(conn, rows)
            conn.commit()
            typer.echo(f"applied: {n} levels set, marked level_by=estimate")
