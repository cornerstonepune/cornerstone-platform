"""`engine curriculum stmt-match`: each outside statement held by a model against the school's objectives, any grade
(CP-54, `stmt_match.py`). `--estimate` counts and prices with no call; `--gold` scores the prompt against the earlier
machine links (a reference, never a gold) and writes nothing but what it cost; `--sample N` asks N askable statements,
spread by a fixed hash, and writes nothing; `--apply --by` writes the matches as machine links of one run, which
`--revert RUN` undoes.

The log of a run on the server is public, so it prints codes and counts only, never a statement's words or a model's
reason (a framework's words may not be republished); the replies themselves are kept on the run's `flow_run` rows."""

import uuid

import typer

from engine.adapters import llm, llm_budget
from engine.core import db, history, settings
from engine.w1_bank import stmt_gaps as sg
from engine.w1_bank import stmt_match as sm
from engine.w1_bank.cli_map import APPLY, BY, _needs_by, _tenant, staff_of
from engine.w1_bank.k2_upload import curriculum_app


def _ask(conn: db.Conn, version: int | None, stage: str | None) -> sm.Ask:
    def ask(variables: dict[str, object], about: str) -> dict[str, object]:
        return llm.generate(conn, sm.PURPOSE, variables, version=version, stage=stage, about=about)

    return ask


def _answer(
    conn: db.Conn, st: sm.Statement, los: list[sm.Objective], ask: sm.Ask, band: str = ""
) -> sm.Answer:
    """The model's answer for one statement; a reply off its schema is a refusal, kept with its shortlist."""
    try:
        return sm.answer(conn, st, los, ask, band)
    except llm.LLMSchemaError as e:
        short = sm.band_list(conn, st, los, band) if band else sm.shortlist(conn, st, los)
        return sm.Answer(st, short, asked=True, problems=[f"reply refused: {e}"])


def spread(items: list[sm.Statement], n: int) -> list[sm.Statement]:
    """`n` of them chosen by a fixed hash, so every run asks the same ones."""
    return sorted(
        items, key=lambda s: (uuid.uuid5(uuid.NAMESPACE_OID, f"{s.framework}/{s.code}").hex, s.code)
    )[:n]


STOP_AFTER = 25  # answers asked of a model before the refusal share means anything


def stop_reason(asked: int, refused: int, spent: float, max_inr: float, max_refused: float) -> str:
    """Why a run must stop now, or "": the rupees it has spent passed `max_inr`, or, after `STOP_AFTER` answers, more
    than `max_refused` of the answers asked of a model were refused (0 turns either guard off)."""
    if max_inr and spent > max_inr:
        return f"spent ₹{spent:.0f}, past the ₹{max_inr:.0f} this run may spend"
    if max_refused and asked >= STOP_AFTER and refused / asked > max_refused:
        return f"{refused} of {asked} answers refused ({refused / asked:.1%}), past {max_refused:.0%}"
    return ""


def gold_scores(version: int = 0, stage: str = "") -> dict[str, float]:
    """`engine eval statement_match`: the prompt against the statements the earlier machine links already hold; links
    nothing and records only what it cost. Its bars are the rows `eval.statement_match.*`."""
    with db.connect() as conn:
        tenant = _tenant(conn)
        los, held = sm.objectives(conn, tenant), sm.held_by(conn, tenant)
        ask = _ask(conn, version or None, stage or None)
        made = [_answer(conn, s, los, ask) for s in sm.statements(conn, tenant, reference=True)]
        scores = sm.score(made, held)
        conn.commit()  # the flow_run rows: what the eval spent
    return scores


def campaign(conn: db.Conn) -> str:
    return llm_budget.line(llm_budget.status(conn, db.tenant_slug(), sm.PURPOSE, None))


def each_inr(conn: db.Conn) -> tuple[float, int, str] | None:
    """What one call has cost in rupees so far (this purpose's, else the objective match's), over how many calls of
    which flow; None before any was paid for."""
    rows = {
        r["flow"]: r
        for r in conn.execute(
            "select flow, count(*) as n, avg(cost_inr) as inr from flow_run where flow = any(%s)"
            " and cost_inr is not null group by flow",
            ([sm.PURPOSE, "lo_skill_match"],),
        ).fetchall()
    }
    got = rows.get(sm.PURPOSE) or rows.get("lo_skill_match")
    return None if got is None else (float(got["inr"]), got["n"], got["flow"])


def price(conn: db.Conn, calls: int) -> str:
    """About what `calls` calls cost in rupees, from what this purpose has cost a call so far, else the objective match's."""
    got = each_inr(conn)
    if got is None:
        return f"{calls} calls; no call of this size has been paid for yet"
    each, n, flow = got
    return f"{calls} calls, about ₹{calls * each:.0f} (₹{each:.2f} a call over {n} {flow} calls)"


def _todo(
    conn: db.Conn, tenant: db.Id, framework: str, band: str, los: list[sm.Objective]
) -> tuple[list[sm.Statement], list[sm.Statement]]:
    """The statements to ask and those of them a model is asked about: in band mode all, after the band's list passes
    its ceiling; else those sharing `stmt.min_shared` words with an objective."""
    if band and band not in settings.config(conn, "stmt.band_level", {}):
        raise typer.BadParameter(f"{band} has no level in stmt.band_level")
    todo = sm.statements(conn, tenant, framework, band=band)
    for subject in dict.fromkeys(s.subject for s in todo if band):
        try:  # a band over its ceiling, in any subject, is refused before any call
            sm.band_list(conn, next(s for s in todo if s.subject == subject), los, band)
        except ValueError as e:
            raise typer.BadParameter(str(e)) from e
    need = sm.size(conn, "stmt.min_shared", 2)
    return todo, [s for s in todo if band or ((sl := sm.shortlist(conn, s, los)) and sl[0][1] >= need)]


@curriculum_app.command("stmt-match")
def stmt_match_(
    framework: str = typer.Option("", "--framework", help="Only this framework's statements"),
    write: bool = APPLY,
    by: str = BY,
    version: int = typer.Option(0, "--version", help="the prompt version (0: the active one)"),
    stage: str = typer.Option("", "--stage", help="the campaign stage that pays for the calls"),
    gold: bool = typer.Option(False, "--gold", help="score against the earlier machine links; links nothing"),
    sample: int = typer.Option(0, "--sample", help="ask only this many askable statements; links nothing"),
    revert: str = typer.Option("", "--revert", help="undo every link of this run id"),
    estimate_only: bool = typer.Option(False, "--estimate", help="count and price; no call"),
    max_inr: float = typer.Option(
        0, "--max-inr", help="stop once this run has spent more rupees (0: no ceiling)"
    ),
    band: str = typer.Option(
        "",
        "--band",
        help="#1320: only the statements of this grade's level (stmt.band_level), each held against every objective of the grade",
    ),
    max_refused: float = typer.Option(
        0, "--max-refused", help="stop once more than this share of answers is refused (0: never)"
    ),
) -> None:
    """CP-54: each outside statement held against the school's objectives of any grade, or none."""
    _needs_by(write, by)
    if write and (gold or sample):
        raise typer.BadParameter("--apply is never a --gold or --sample run")
    with db.connect() as conn:
        tenant = _tenant(conn)
        if revert:
            typer.echo(f"{sm.revert(conn, tenant, uuid.UUID(revert))} links of run {revert} undone")
            conn.commit()
            return
        if gold:
            scores = gold_scores(version, stage)
            typer.echo(f"gold (a reference, not a gold): {scores}")
            return
        los = sm.objectives(conn, tenant)
        todo, askable = _todo(conn, tenant, framework, band, los)
        if sample:
            todo = spread(askable, sample)
        typer.echo(
            f"{len(todo)} statements, {len(askable)} askable of {len(sm.statements(conn, tenant, framework, band=band))};"
            f" {price(conn, len(askable) if not sample else len(todo))}; {campaign(conn)}"
        )
        if estimate_only:
            return
        staff = staff_of(conn, by) if write else None
        ask, run, made, links = _ask(conn, version or None, stage or None), uuid.uuid4(), [], 0
        began = db.one(conn, "select clock_timestamp() as t", ())["t"]
        stopped = ""
        for s in todo:
            a = _answer(conn, s, los, ask, band)
            made.append(a)
            typer.echo(
                f"  {s.framework} {s.code} -> "
                + (", ".join(f"{m.code} {m.relation}" for m in a.matches) or "none")
                + (f" {a.problems}" if a.problems else "")
            )
            if write and staff is not None:
                links += sm.record(conn, tenant, run, a)
            conn.commit()  # each answer's flow_run row, so an interrupted run keeps what it spent
            spent = db.one(
                conn,
                "select coalesce(sum(cost_inr), 0) as n from flow_run where flow = %s and started_at >= %s",
                (sm.PURPOSE, began),
            )["n"]
            asked = [x for x in made if x.asked]
            stopped = stop_reason(
                len(asked), sum(bool(x.problems) for x in asked), float(spent), max_inr, max_refused
            )
            if stopped:
                typer.echo(f"STOPPED after {len(made)} statements: {stopped}")
                break
        typer.echo(
            f"{len(made)} statements: {sum(bool(a.matches) for a in made)} matched, "
            f"{sum(not a.matches and not a.problems for a in made)} none, {sum(bool(a.problems) for a in made)} refused; "
            f"{links} links made; campaign after: {campaign(conn)}; run {run}"
            + ("" if write else " (dry: nothing recorded)")
        )
        if stopped:
            raise typer.Exit(1)  # the run is red on GitHub; what it made is one run, undone whole by --revert


@curriculum_app.command("stmt-gaps")
def stmt_gaps_(
    framework: str = typer.Option("", "--framework", help="the framework whose gaps are listed or filled"),
    write: bool = APPLY,
    by: str = BY,
    revert: str = typer.Option("", "--revert", help="undo every objective and link of this run id"),
) -> None:
    """#1346: the statements no objective of their level's grades holds; each filled with a new objective in its home
    band (`stmt.gap_home`). No model is called. Prints codes and counts only."""
    _needs_by(write, by)
    with db.connect() as conn:
        tenant = _tenant(conn)
        if revert:
            history.by(conn, f"engine:stmt-gaps {by or 'revert'}")
            removed, kept = sg.revert_gaps(conn, tenant, uuid.UUID(revert))
            typer.echo(
                f"{removed} objectives of run {revert} undone with their links; {len(kept)} kept {kept or ''}"
            )
            conn.commit()
            return
        if not framework:
            raise typer.BadParameter("--framework is required")
        if bare := sg.unlinked_bands(conn, tenant, framework):
            for b in bare:
                typer.echo(f"{b} has no link to {framework} yet: run stmt-match --band {b} first")
            raise typer.Exit(1)
        worded, blank = sg.unworded(sg.gaps(conn, tenant, framework))
        placed, left = sg.by_home(conn, worded)
        if blank:
            typer.echo(f"no words loaded, skipped: {len(blank)} gaps: {', '.join(g.code for g in blank)}")
        for band, items in sorted(placed.items()):
            typer.echo(f"{band}: {len(items)} gaps: {', '.join(g.code for g in items)}")
        if left:
            typer.echo(
                f"no home, skipped: {len(left)} gaps at {sorted({g.level for g in left})}: {', '.join(g.code for g in left)}"
            )
        typer.echo(
            f"{sum(map(len, placed.values()))} gaps to fill" + ("" if write else " (dry: nothing recorded)")
        )
        if not write or not placed:
            return
        staff_of(conn, by)
        run = uuid.uuid4()
        made, undone = sg.fill(conn, tenant, run, placed, by)
        typer.echo(
            f"{made} objectives made, each held as meets; no subject or band to file under: {undone or 'none'}; run {run}"
        )
        conn.commit()
