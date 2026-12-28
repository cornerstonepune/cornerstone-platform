"""W2's commands — `engine week …`: the class list, each child's prescription, the pack in handout order,
and its approval. `engine/cli.py` only mounts this."""

import json
import sys
from pathlib import Path

import typer

from engine.core import db, roster
from engine.w2_print import assemble, focus_paper, given, maker, pack, prescribe, shelf

week_app = typer.Typer(help="W2 — the week's papers", no_args_is_help=True)


@week_app.command("roster")
def week_roster(path: str) -> None:
    """Import or update the class list. Names go to the pii schema and nowhere else."""
    counts = roster.load(Path(path))
    for k in ("added", "already known"):
        typer.echo(f"  {k:<14}{counts[k]:>4}")
    for c in counts["grade changed"]:
        typer.echo(f"  grade changed  {c}")
    for c in counts["kept as changed on the site"]:
        typer.echo(f"  left as changed here  {c}")


@week_app.command("prescribe")
def week_prescribe(
    section: str,
    week: str,
    skill_set: str = typer.Option(..., "--set", help="What was taught — the teacher's declaration"),
    kind: str = typer.Option("practice", "--kind", help="practice | assessment | evaluation"),
) -> None:
    """Choose each child's difficulty for the week, and say which rule chose it."""
    with db.connect() as conn:
        rows = prescribe.for_class(conn, section, week, skill_set, kind)
        conn.commit()
    for r in rows:
        typer.echo(
            f"  {r['roll_no']:<4}{r['band']:<4}{r['difficulty']:<9}{prescribe.RULES.get(r['rule'], r['rule'])}"
        )
    by = {}
    for r in rows:
        by[r["difficulty"]] = by.get(r["difficulty"], 0) + 1
    typer.echo("  " + " · ".join(f"{n} at {d}" for d, n in sorted(by.items())))


@week_app.command("assemble")
def week_assemble(
    section: str,
    week: str,
    kind: str = typer.Option("practice", "--kind"),
    out: str = typer.Option("data/packs", "--out"),
    actor: str = typer.Option("engine-cli", "--actor", help="Who is printing — recorded on every name read"),
) -> None:
    """Build one paper per child plus spares, render them, and merge the pack in handout order."""
    outdir = db.REPO_ROOT / out / f"{section}-{week}-{kind}"
    with db.connect() as conn:
        built = assemble.for_week(conn, section, week, kind)
        for s in built["short"]:
            typer.echo(f"  SHORT  {s['roll_no']} at {s['difficulty']}: {s['why']}", err=True)
        if not built["sheets"]:
            conn.rollback()
            typer.echo("  nothing assembled — see why above", err=True)
            raise typer.Exit(1)
        summary = assemble.render(conn, built, outdir, week, actor, kind)
        conn.commit()
    typer.echo(f"  {summary['sheets']} named · {summary['spares']} spare · {summary['pages']} pages")
    typer.echo(f"  {summary['pack']}")


@week_app.command("approve")
def week_approve(
    section: str,
    week: str,
    kind: str = typer.Option("practice", "--kind"),
    by: str = typer.Option(..., "--by", help="Who is approving — written on every sheet in the week"),
) -> None:
    """N7's gate by hand, for an operator without the screen. The database refuses a printed sheet
    that cannot say who allowed it, so this is the only way it reaches a child."""
    with db.connect() as conn:
        out = pack.approve(conn, section, week, kind, by)
        conn.commit()
    typer.echo(
        f"  {out['sheets']} sheets approved by {out['approved_by']}"
        f" — {out['named']} named, {out['spares']} spare"
    )


@week_app.command("pack")
def week_pack(section: str, week: str, kind: str = typer.Option("practice", "--kind")) -> None:
    """The approved pack as one PDF, in handout order; refused while any paper in it waits for a teacher."""
    with db.connect() as conn:
        out = pack.pdf(conn, section, week, kind, db.REPO_ROOT / "data" / "packs", "engine week pack")
    typer.echo(f"  {out}")


@week_app.command("listed")
def week_listed(by: str = typer.Option(..., "--by", help="Whose name the papers are made in")) -> None:
    """Make the papers listed on standard input (JSON, `maker.make_listed`): each waits for approval. Codes only."""
    with db.connect() as conn:
        out = maker.make_listed(conn, json.load(sys.stdin), by)
        conn.commit()
    typer.echo(f"  {len(out['made'])} made, waiting for approval: {' '.join(out['made'])}")
    typer.echo(f"  {len(out['already'])} already there")


@week_app.command("focus")
def week_focus(
    section: str,
    first_name: str,
    week: str,
    make: bool = typer.Option(False, "--make", help="Print the paper; without it only the plan is shown"),
    by: str = typer.Option(
        "", "--by", help="Who approves it; required with --make (names are read through the logging accessor)"
    ),
) -> None:
    """One child's next paper, chosen from their own graph: the areas they lag in and why, the questions. With
    --make, the person named by --by approves it and it prints in their name."""
    if make and not by.strip():
        raise typer.BadParameter(
            "a paper prints only when a person approves it: name them with --by", param_hint="--by"
        )
    with db.connect() as conn:
        child = str(roster.find(conn, section, first_name, by or "cli"))
        if make:
            now = focus_paper.approved(conn, child, week)  # made again from here, it replaces the week's
            p = focus_paper.make(conn, child, week, by, replaces=now["qr"] if now else None)
            given.print_opened(conn, [p["qr"]], by)  # the file is in the operator's hands
            conn.commit()
        else:
            p = focus_paper.plan(conn, child, week)
    if not p["areas"]:
        typer.echo("  nothing to work on: no area this child lags in yet")
        return
    for a in p["areas"]:
        typer.echo(f"  {a['name']} — {a['level']} · {len(a['questions'])} questions · {a['why']}")
    if make:
        typer.echo(f"  printed {p['questions']} questions · QR {p['qr']} · {p['pdf_path']}")


@week_app.command("unapproved")
def week_unapproved() -> None:
    """The levels classes' papers draw on today whose questions are not approved yet: what F1g would take off their
    papers (goals/f1g-approval-gates-papers.yaml), one line a level with the classes it would close for. Reads only;
    run it against live before F1g ships."""
    with db.connect() as conn:
        rows = shelf.closing(conn)
    levels: dict[tuple, list[str]] = {}
    held: dict[tuple, int] = {}
    for r in rows:
        levels.setdefault((r["skill"], r["level"]), []).append(r["class"])
        held[(r["skill"], r["level"])] = r["questions"]
    for (skill, level), classes in sorted(levels.items()):
        typer.echo(f"  {skill:<14}{level:<9}{held[(skill, level)]:>5} questions · {', '.join(classes)}")
    typer.echo(
        f"  {len(levels)} levels in {len({k[0] for k in levels})} skills would close, for"
        f" {len({r['class'] for r in rows})} classes; each opens again once the coordinator approves it on its"
        " skill's page"
    )
