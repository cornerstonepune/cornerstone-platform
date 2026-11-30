"""`engine curriculum chain-draft` (CP-54 B4, no model): what code alone decides about the chain from an LO to the child:
counts and, for the LOs the spine gives several capabilities, the shortlist file the model step reads. Writes no row.
`--sql` prints the four counts as SELECTs to count on a database this command does not connect to."""

import hashlib
import json
from pathlib import Path

import typer

from engine.core import db, settings
from engine.w1_bank import (
    chain_draft,
    cli_counts,  # noqa: F401 — registers `curriculum counts`
    cli_lo_write,  # noqa: F401 — registers `curriculum lo-write`
)
from engine.w1_bank.k2_upload import curriculum_app

SHORTLIST = db.REPO_ROOT / "data" / "chain" / "capability_shortlist.json"
OUT = SHORTLIST  # the folder of the files is OUT.parent


@curriculum_app.command("chain-draft")
def chain_draft_(
    sql: bool = typer.Option(False, "--sql", help="print the four counts as SELECTs and stop"),
    out: Path = typer.Option(SHORTLIST, "--shortlist", help="where the model step's shortlist is written"),
) -> None:
    """Count what code decides: LOs to rewrite, capability by the spine, engine skill -> LO, topics by exact unit name."""
    with db.connect() as conn:
        if sql:
            for name, query in chain_draft.sql_all(chain_draft.rules(conn)).items():
                typer.echo(f"-- {name}\n{query};")
            return
        tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        got = chain_draft.counts(conn, tenant)
    short = got.pop("shortlist")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(short, indent=1))
    for band, kinds in sorted(got["rewrite"].items()):
        total = sum(kinds.values())
        typer.echo(f"  {band}: {total} LOs; {kinds.get('observable', 0)} read as something a child does; "
                   f"to rewrite or fold: " + ", ".join(f"{k} {n}" for k, n in sorted(kinds.items()) if k != "observable"))  # fmt: skip
    c = got["capability"]
    typer.echo(
        f"  capability by the spine: {c['one']} LOs one answer, {c['several']} several (shortlist: {out})"
    )
    t = got["tests"]
    typer.echo(
        f"  engine skill -> LO: {t['one']} skills exactly one LO, {t['several']} several, {t['none']} none"
    )
    typer.echo(f"  topics by exact unit name: {got['topics']} LOs")


def _cost(conn: db.Conn, jobs: list[dict]) -> tuple[int, float, float]:
    """(model calls, rupees, dollars) a list of jobs would cost: each job's frame, standard and inputs in, a short answer out, a
    WRITE job also read once by its validator and retried one time in five. A job code answers itself costs nothing
    (`chain_choose.asks`). Estimated from the prices row, no call."""
    from engine.core import skill_spec
    from engine.w1_bank import chain_choose

    jobs = [j for j in jobs if chain_choose.asks(j)]

    prices = settings.config(conn, "llm.prices") or {}
    rate = float((settings.config(conn, "llm.campaigns") or {}).get("cp-54", {}).get("inr_per_usd", 88))
    calls, inr = 0, 0.0
    for kind in {j["skill"] for j in jobs}:
        s = skill_spec.read(settings.SEED / "skills" / kind)
        mine = [j for j in jobs if j["skill"] == kind]
        base = len(s["standard"]) + 1500
        for model, factor, out_tokens, share in (
            (
                s["writer_model"],
                1.0 if s["mode"] == "choose" else 1.2,
                120 if s["mode"] == "choose" else 250,
                1,
            ),
            (s["validator_model"], 1.2, 150, 0 if s["mode"] == "choose" else 1),
        ):
            if not share:
                continue
            p = prices.get(model, {"in": 0, "out": 0})
            for j in mine:
                tokens_in = (base + len(str(j["inputs"])) + len(str(j["options"]))) / 3.5
                inr += factor * (tokens_in * p["in"] + out_tokens * p["out"]) / 1_000_000
                calls += int(factor + 0.99)
    return calls, inr, inr / rate


def _stage_by(conn: db.Conn, write: bool, by: str) -> None:
    from engine.w1_bank.cli_map import _needs_by, staff_of

    _needs_by(write, by)
    if write:
        staff_of(conn, by)  # refuses an email no one has


@curriculum_app.command("chain-link")
def chain_link(
    kind: str = typer.Argument(..., help="capability | skill_lo | topic"),
    estimate_only: bool = typer.Option(
        False, "--estimate", help="build every input, count the calls and price them; no call"
    ),
    write: bool = typer.Option(
        False,
        "--apply",
        help="apply the answers as the machine's; without it they are only written to data/chain",
    ),
    by: str = typer.Option("", "--by", help="the email of the member of staff running it"),
    stage: str = typer.Option("draft", "--stage", help="the cp-54 campaign's stage that pays"),
    limit: int = typer.Option(0, "--limit", help="ask about this many only (a probe); 0 is every one"),
    code_only: bool = typer.Option(
        False,
        "--code-only",
        help="capability only, no model: academic objectives take their subject's default (low); the rest are left",
    ),
) -> None:
    """Make the chain's missing links with the skills' machines: each answer a row of the seed files' form, never empty."""
    from engine.skills import machines
    from engine.w1_bank import apply_seed, chain_choose

    if kind not in chain_choose.KINDS:
        raise typer.BadParameter(f"kind is one of {', '.join(chain_choose.KINDS)}")
    with db.connect() as conn:
        _stage_by(conn, write, by)
        tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        jobs, folded = chain_choose.plan(conn, tenant, kind)
        jobs = jobs[:limit] if limit else jobs
        if code_only:
            if kind != "capability":
                raise typer.BadParameter("--code-only is for the capability run")
            rows, left = chain_choose.code_only(jobs)
            typer.echo(
                f"capability, code only: {len(rows)} take their subject's default (low), {len(left)} left (no default)"
            )
            if estimate_only:
                return
            if write:
                rep, run = apply_seed.apply_rows(conn, tenant, kind, rows, by)
                typer.echo(
                    f"  applied: {rep.counts() or 'nothing new'}, {len(rep.rejected)} rejected, skipped {rep.skipped}; run {run}"
                )
            conn.commit()
            return
        calls, rupees, dollars = _cost(conn, jobs)
        coded = sum(not chain_choose.asks(j) for j in jobs)
        typer.echo(
            f"{kind}: {len(jobs)} to answer, {coded} of them by code with no call, {len(folded)} folded by code;"
            f" about {calls} calls, about ${dollars:.2f} (₹{rupees:.0f})"
        )
        if estimate_only:
            return
        answers = chain_choose.run(conn, tenant, kind, jobs, machines.model_ask(conn, None, stage))
        rows = folded + answers
        look = chain_choose.disagreements(kind, jobs, answers)
        settings.put(
            conn,
            f"chain_disagreements.{kind}",
            look,
            description="CP-54: the answers to check first, by the machine's own doubt",
        )
        OUT.parent.mkdir(parents=True, exist_ok=True)
        file = OUT.parent / f"{kind}.json"
        file.write_text(json.dumps({"rows": rows}, indent=1, ensure_ascii=False))
        low = sum(r.get("confidence") == "low" for r in rows)
        typer.echo(f"  {len(rows)} answers ({low} low confidence) written to {file}")
        typer.echo(f"  {len(look)} to check first, in the setting chain_disagreements.{kind}")
        if write:
            rep, run = apply_seed.apply_rows(conn, tenant, kind, rows, by)
            typer.echo(
                f"  applied: {rep.counts() or 'nothing new'}, {len(rep.rejected)} rejected, skipped {rep.skipped}; run {run}"
            )
        conn.commit()  # the answers, and the flow_run rows of what was spent


def _kept(ask, path: Path, versions: dict[str, int]):  # noqa: ANN001
    """`ask`, but a reply that came back whole is kept in `path` and given again to the same question: a rerun asks
    nothing for a row it has finished. The key holds the purpose's skill version, so a new version of a skill never
    reuses its old replies while the other skill's replies are reused."""
    done = json.loads(path.read_text()) if path.exists() else {}

    def go(purpose: str, variables: dict, about: str) -> dict:
        key = hashlib.sha256(
            json.dumps(
                [purpose, versions[purpose.removeprefix("skill.").removesuffix(".validate")], variables],
                sort_keys=True,
                ensure_ascii=False,
            ).encode()
        ).hexdigest()
        if key not in done:
            reply = ask(purpose, variables, about)
            if "_refused" in reply:
                return reply
            done[key] = reply
            path.write_text(json.dumps(done, ensure_ascii=False))
        return done[key]

    return go


@curriculum_app.command("build")
def build_(
    grade: str = typer.Option(..., "--grade"),
    subject: str = typer.Option(..., "--subject"),
    unit: str = typer.Option(..., "--unit", help="the unit's name, as the lines' `sub_unit`"),
    source: Path = typer.Option(
        ..., "--in", help='{"lines": [{text, sub_unit, order}], "ncert": [{text, competency}]}'
    ),
    out: Path = typer.Option(..., "--out", help="where result.json is written"),
    estimate_only: bool = typer.Option(False, "--estimate", help="price the run; no model call"),
    max_inr: float = typer.Option(
        300, "--max-inr", help="the run stops before the call that would pass this"
    ),
    unscored: bool = typer.Option(
        False, "--unscored", help="run although a skill has no recorded passing score"
    ),
    stage: str = typer.Option("draft", "--stage", help="the cp-54 campaign's stage that pays"),
) -> None:
    """One unit through load, write, place and check; proposals and result.json only, no objective row."""
    from engine.skills import machines, spend
    from engine.w1_bank import chain_build

    data = json.loads(source.read_text())
    lines = [ln for ln in data["lines"] if ln["sub_unit"] == unit]
    if not lines:
        raise typer.BadParameter(f"no line of {source} is in the unit {unit!r}")
    one = {"lines": lines, "ncert": data["ncert"]}
    with db.connect() as conn:
        t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        typer.echo(
            f"estimate: about ₹{chain_build.estimate(conn, t, one, grade, subject):.0f} for {len(lines)} lines, no call made"
        )
        if estimate_only:
            return
        skills = chain_build._skills()
        if not unscored and not all(settings.numbers(conn, f"eval.skill.{n}.") for n in skills):
            raise typer.BadParameter(
                "a skill has no recorded passing score: run its eval, or give --unscored"
            )
        versions = {n: s["version"] for n, s in skills.items()}
        asks = {
            n: machines.model_ask(conn, v, stage) for n, v in versions.items()
        }  # each skill at its own version
        ask = _kept(
            lambda purpose, variables, about: asks[purpose.removeprefix("skill.").removesuffix(".validate")](
                purpose, variables, about
            ),
            out.with_name(out.name + ".calls.json"),
            versions,
        )
        since = spend.started(conn)
        try:
            result = chain_build.build(
                conn, t, one, grade, subject, ask, lambda: spend.spent(conn, since), max_inr
            )
        except chain_build.CeilingError as e:
            conn.commit()  # what was spent is on record
            typer.echo(f"STOPPED: {e}", err=True)
            raise typer.Exit(1) from e
        conn.commit()
    out.write_text(
        json.dumps({**result, **({"unscored": True} if unscored else {})}, indent=1, ensure_ascii=False)
    )
    typer.echo(f"{len(result['objectives'])} objectives, {len(result['not_objectives'])} none, {len(result['held'])} held; "
               f"spent ₹{result['spend_inr']:.2f}; written to {out}")  # fmt: skip
