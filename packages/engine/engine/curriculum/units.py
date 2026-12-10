"""`engine curriculum units --grade <G>`: each live objective of a grade and subject gets one unit, by code from the school's
own heading (`learning_objective.unit`), no model (ADR 0195 item 2; issue #1366). Config `curriculum.units`: `refer_pattern`
(a heading that points at another objective's heading) and `not_units` (headings that are no unit: sessions, projects)."""

import re
import uuid
from dataclasses import dataclass, field

import typer
from psycopg.errors import ForeignKeyViolation
from psycopg.types.json import Jsonb

from engine.core import db, history, settings
from engine.curriculum.link_questions import NotInScope, subject_of

FLOW = "curriculum.units"
MADE_BY = "code:units v1"


@dataclass
class Unit:
    code: str
    title: str
    new: bool  # a unit this run makes (False: an existing unit takes more objectives)
    los: list[str] = field(default_factory=list)
    first_ord: int = 1  # the unit_ord of its first objective here


@dataclass
class Plan:
    grade: str
    subject: str
    units: list[Unit] = field(default_factory=list)
    unplaced: list[tuple[str, str]] = field(default_factory=list)  # (objective code, why or heading)


def plan(conn: db.Conn, t: db.Id, grade: str, subject: str | None = None) -> Plan:
    """What `--apply` would do for `grade`; raises NotInScope. Objectives with a unit are never moved. `subject`: a
    Studio build's own subject (#1397), any grade; its new units are coded `U-<subject>-<grade>-NN` unless it is the scope's
    subject, so two subjects of one grade never share a code."""
    scoped = (settings.config(conn, "curriculum.scope", tenant=t) or {}).get("subject")
    if subject is None:
        subject = subject_of(conn, t, grade)
    prefix = f"U-{grade}" if subject == scoped else f"U-{subject}-{grade}"
    cfg = settings.config(conn, "curriculum.units", tenant=t) or {}
    refer, not_units = re.compile(cfg.get("refer_pattern") or r"(?!)"), set(cfg.get("not_units") or [])
    rows = conn.execute(
        "select code, btrim(coalesce(unit, '')) as unit, unit_code from learning_objective where tenant_id = %s"
        " and band = %s and subject_code = %s and not retired order by code",
        (t, grade, subject),
    ).fetchall()
    heading = {r["code"]: r["unit"] for r in rows}
    out = Plan(grade, subject)
    groups: dict[str, list[str]] = {}
    for r in rows:
        if r["unit_code"]:
            continue
        h = r["unit"]
        if m := refer.fullmatch(h):
            h = heading.get(m.group(1), "")  # one hop: a reference to a reference stays unresolved
            if not h or refer.fullmatch(h):
                out.unplaced.append((r["code"], f"{r['unit']} (no heading to take)"))
                continue
        if not h or h in not_units:
            out.unplaced.append((r["code"], h or "(no heading)"))
            continue
        groups.setdefault(h, []).append(r["code"])
    have = {
        r["title"]: r
        for r in conn.execute(
            "select u.code, u.title, u.ord, (select coalesce(max(unit_ord), 0) from learning_objective l"
            " where l.tenant_id = u.tenant_id and l.unit_code = u.code) as last from curriculum_unit u"
            " where u.tenant_id = %s and u.grade = %s and u.subject_code = %s and u.status <> 'retired'",
            (t, grade, subject),
        )
    }
    n = max((r["ord"] for r in have.values()), default=0)
    for h, los in sorted(
        groups.items(), key=lambda kv: kv[1][0]
    ):  # units in the order of their lowest objective code
        if h in have:
            out.units.append(Unit(have[h]["code"], h, False, los, have[h]["last"] + 1))
        else:
            n += 1
            out.units.append(Unit(f"{prefix}-{n:02d}", h, True, los))
    return out


def print_plan(p: Plan) -> None:
    for u in p.units:
        typer.echo(f"  {u.code}  {u.title}  {len(u.los)} objectives" + ("" if u.new else " (unit exists)"))
    for code, why in p.unplaced:
        typer.echo(f"  unplaced {code}  {why}")
    n = sum(u.new for u in p.units)
    typer.echo(
        f"{p.grade}: {n} units to make, {sum(len(u.los) for u in p.units)} objectives to place, {len(p.unplaced)} unplaced"
    )


def apply(conn: db.Conn, t: db.Id, p: Plan, by: str) -> uuid.UUID:
    """Makes the planned units (draft) and places their objectives; one `flow_run` row keeps what was done."""
    history.by(conn, f"engine:units {by}")
    run, done = uuid.uuid4(), []
    for u in p.units:
        if u.new:
            conn.execute(
                "insert into curriculum_unit (tenant_id, code, subject_code, grade, ord, title, made_by)"
                " values (%s, %s, %s, %s, %s, %s, %s)",
                (t, u.code, p.subject, p.grade, int(u.code.rsplit("-", 1)[1]), u.title, MADE_BY),
            )
        for k, lo in enumerate(u.los, u.first_ord):
            conn.execute(
                "update learning_objective set unit_code = %s, unit_ord = %s where tenant_id = %s and code = %s"
                " and unit_code is null",
                (u.code, k, t, lo),
            )
        done.append({"unit": u.code, "made": u.new, "los": u.los})
    conn.execute(
        "insert into flow_run (id, tenant_id, flow, trigger, status, finished_at, request, result)"
        " values (%s, %s, %s, 'engine', 'ok', now(), %s, %s)",
        (run, t, FLOW, Jsonb({"by": by, "grade": p.grade}), Jsonb({"units": done})),
    )
    return run


def revert(conn: db.Conn, t: db.Id, run: uuid.UUID) -> tuple[int, int, list[str]]:
    """Undoes one `apply`: clears the placement it set and deletes the units it made, each unit only while it is still draft
    and no lesson holds it. → (objectives cleared, units deleted, the units kept and why)."""
    got = conn.execute(
        "select result from flow_run where id = %s and tenant_id = %s and flow = %s", (run, t, FLOW)
    ).fetchone()
    if not got:
        raise ValueError(f"{run} is not a run of {FLOW}")
    cleared, deleted, kept = 0, 0, []
    for d in got["result"]["units"]:
        u = conn.execute(
            "select status from curriculum_unit where tenant_id = %s and code = %s", (t, d["unit"])
        ).fetchone()
        if d["made"] and u and u["status"] != "draft":
            kept.append(f"{d['unit']} (no longer draft)")
            continue
        if conn.execute(
            "select 1 from lesson where tenant_id = %s and unit_code = %s limit 1", (t, d["unit"])
        ).fetchone():
            kept.append(f"{d['unit']} (a lesson holds it)")
            continue
        cleared += conn.execute(
            "update learning_objective set unit_code = null, unit_ord = null where tenant_id = %s and unit_code = %s"
            " and code = any(%s)",
            (t, d["unit"], d["los"]),
        ).rowcount
        if d["made"] and u:
            try:
                with conn.transaction():
                    conn.execute(
                        "delete from curriculum_unit where tenant_id = %s and code = %s", (t, d["unit"])
                    )
                deleted += 1
            except ForeignKeyViolation:  # an objective placed since still holds it
                kept.append(f"{d['unit']} (an objective placed since holds it)")
    return cleared, deleted, kept


def register(app: typer.Typer) -> None:
    @app.command("units")
    def units_(
        grade: str = typer.Option("", "--grade", help="One of config curriculum.scope's grades"),
        write: bool = typer.Option(False, "--apply", help="Make the units; without it nothing is written"),
        by: str = typer.Option("", "--by", help="Email of the member of staff making them (with --apply)"),
        undo: str = typer.Option("", "--revert", help="Undo the units and placements of this run id"),
    ) -> None:
        """Units of one grade by code, from the school's own headings (ADR 0195 item 2). No model is called."""
        if write and not by.strip():
            raise typer.BadParameter("--by is required with --apply: every row keeps who made it")
        if not grade and not undo:
            raise typer.BadParameter("--grade is required")
        with db.connect() as conn:
            t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
            if undo:
                history.by(conn, f"engine:units {by or 'revert'}")
                try:
                    c, d, kept = revert(conn, t, uuid.UUID(undo))
                except ValueError as x:
                    typer.echo(str(x), err=True)
                    raise typer.Exit(2) from x
                typer.echo(f"{c} objectives cleared, {d} units deleted; {len(kept)} kept {kept or ''}")
                conn.commit()
                return
            try:
                p = plan(conn, t, grade)
            except NotInScope as x:
                typer.echo(str(x), err=True)
                raise typer.Exit(2) from x
            print_plan(p)
            if not write:
                typer.echo("(dry: nothing recorded)")
                return
            if (
                not (row := conn.execute("select public.staff_of_email(%s) as id", (by,)).fetchone())
                or not row["id"]
            ):
                raise typer.BadParameter("no one member of staff has the email given to --by")
            typer.echo(f"run {apply(conn, t, p, by)}")
            conn.commit()
