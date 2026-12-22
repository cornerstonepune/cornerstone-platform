"""The evals `engine eval` runs that take only the prompt version they score, and every eval's verdict against its
bars (goals/p1-done-means-every-check.yaml). Out of `cli.py`, which was at its ceiling, when the curriculum mapping
agents' eval joined them (goals/m1-05-mapping-agents.yaml)."""

import json
from pathlib import Path

import typer

from engine.adapters import llm
from engine.adapters.llm import LLMError
from engine.checks import bars
from engine.core import db
from engine.desk import notice_draft
from engine.w1_bank import (
    cli_lo_match,
    cli_map,
    cli_stmt_match,
    generate,
    lo_match,
    objective_suggest,
    stmt_match,
    story_eval,
    story_shape,
)
from engine.w1_bank.k2_upload import curriculum_app
from engine.w1_bank.map_agents import model_ask, recorded_ask
from engine.w2_print import cli_plan_author, materials_read_eval, plan_author
from engine.w4_close import assessment_note
from engine.work import ask as work_ask
from engine.work import one_to_one, playbook_draft


def unanswered(r, n):
    """A Jev eval Jev did not answer fails and says why: with no key it used to score as nothing chosen, and pass."""
    if r["unanswered"]:
        typer.echo(f"JEV  not answered on {r['unanswered']} of {n}: {r['error']}", err=True)
        raise typer.Exit(1)


def of(part: float, whole: float) -> float:
    return part / whole if whole else 0.0


def held(purpose: str, scores: dict[str, float]) -> None:
    """An eval's scores against its bars, rows in `threshold` (`checks.bars`): it exits 1 below any bar, or with none
    on record (goals/p1-done-means-every-check.yaml)."""
    with db.connect() as conn:
        missed = bars.short(scores, bars.bars(conn, purpose))
    for m in missed:
        typer.echo(f"  BELOW  {purpose}: {m}", err=True)
    if missed:
        raise typer.Exit(1)
    typer.echo(f"  {purpose}: every bar met")


def _eval_english_generate(version: int, *_: object) -> None:
    """english_generate: the share of the questions written for the fixed samples that pass every check."""
    with db.connect() as conn:
        try:
            r = generate.evaluate(conn, version or None)
        except LLMError as e:
            conn.commit()
            typer.echo(f"MODEL  {e}", err=True)
            raise typer.Exit(1)
        conn.commit()  # the flow_run rows: what the eval spent; nothing else is written
    typer.echo(json.dumps(r, indent=2, ensure_ascii=False))
    typer.echo(f"english_generate v{version or 'active'}: {r['kept']}/{r['returned']} passed every check")
    return held(generate.PURPOSE, {"kept": of(r["kept"], r["returned"])})


def _eval_story_shape(version: int, *_: object) -> None:
    """story_shape: stories placed in the right case, and one-step answers computed right."""
    with db.connect() as conn:
        r = story_eval.evaluate(conn, version=version or None)
        conn.commit()
    for m in r["misses"]:
        typer.echo(
            f"  {'LEFT' if m['got'] is None else 'MISS':<5} {m['text'][:60]}  wanted {m['want']}, {m['got'] or m['why']}"
            + "".join(f"\n          Jev: {o} {p:.2f}" for o, p in m.get("ranked") or [])
        )
    typer.echo(
        f"  {story_shape.PURPOSE}: named {r['named']}/{r['n']}, the shape right on {r['right']} · one-step answers computed"
        f" {r['keyed']}, wrong {r['wrong_answer']} · left for a person {r['left']}"
    )
    unanswered(r, r["n"])
    return held(
        story_shape.PURPOSE, {"shape_right": of(r["right"], r["n"]), "wrong_answers": r["wrong_answer"]}
    )


def _score_notes(conn, version, ask=None, limit=None):
    """assessment_note, rule 7: the version drafts a note for every child with a signed-off assessment, code holds each to its facts.
    The bar is every one. → {"n", "passed", "first_try", "failures", "drafts"}."""
    out = {"version": version, "n": 0, "passed": 0, "first_try": 0, "failures": [], "drafts": []}
    pairs = conn.execute(
        "select distinct pa.child_id, pa.assessment_key from paper_assessment pa join capture c"
        " on c.sheet_instance_id = pa.sheet_instance_id and c.superseded_by is null"
        " join item_result r on r.capture_id = c.id and r.state = 'confirmed'"
        " order by pa.assessment_key, pa.child_id"
    ).fetchall()[:limit]
    for k in pairs:
        try:
            got = assessment_note.draft(conn, k["child_id"], k["assessment_key"], ask=ask, version=version)
        except LLMError as e:  # one child's failure is counted, never the end of the others'
            got = {"problems": [str(e)]}
        if got is None:
            continue
        out["n"] += 1
        who = str(k["child_id"])[:8]
        if got["problems"]:
            out["failures"].append({"child": who, "problems": got["problems"]})
            continue
        out["passed"] += 1
        out["first_try"] += got["attempts"] == 1
        out["drafts"].append({"child": who, "assessment": k["assessment_key"], "draft": got["draft"]})
    return out


def _eval_assessment_note(version: int, *_: object) -> None:
    """assessment_note: a note drafted for every child with a signed-off assessment, each held to its facts; the bar is every one."""
    with db.connect() as conn:
        r = _score_notes(conn, version or None)
        conn.commit()  # the flow_run rows: what the eval spent
    typer.echo(json.dumps(r, indent=2, ensure_ascii=False))
    typer.echo(
        f"assessment_note v{version or 'active'}: {r['passed']}/{r['n']} held to their facts, {r['first_try']} first time"
    )
    if r["n"]:  # the share held to its facts against its bar row (eval.assessment_note.held)
        held(assessment_note.PURPOSE, {"held": of(r["passed"], r["n"])})


def _curriculum_map(r: dict[str, float]) -> None:
    typer.echo(
        f"  {cli_map.PURPOSE}: {int(r['n'])} held out · every skill right {r['skill_all_right']:.3f} · people's"
        f" skills found {r['skill_found']:.3f} · passed on their own {r['auto_passed']:.3f}"
    )
    held(cli_map.PURPOSE, r)


def _kept(conn, ask):
    """Each call's flow_run row (cost, prompt version, the reply and why it was refused) is committed as it is made, so
    a run that dies afterwards still has what it spent and what it was told."""

    def keep(*a, **k):
        try:
            return ask(*a, **k)
        finally:
            conn.commit()

    return keep


def _eval_curriculum_map(version: int, dev: bool = False, validate_version: int = 0) -> None:
    """curriculum_map: the agents map the held-out share of what people mapped, blind (or, with `dev`, the dev set);
    the model's replies (on the box, where the key is). `version` is the proposer's, `validate_version` the checker's.
    The calls spend from the campaign's `dev_eval` or `held_out` stage."""
    stage = "dev_eval" if dev else "held_out"
    with db.connect() as conn:
        try:
            ask = _kept(conn, model_ask(conn, version or None, validate_version or None, stage, typer.echo))
            r = cli_map.evaluate(conn, ask, dev=dev)
        except LLMError as e:
            conn.commit()
            typer.echo(f"MODEL  {e}", err=True)
            raise typer.Exit(1)
        conn.commit()  # the flow_run rows: what the eval spent; nothing else is written
    _curriculum_map(r)


@curriculum_app.command("eval")
def curriculum_eval(
    recorded: Path = typer.Option(..., "--recorded", help="A recorded run's replies"),
) -> None:
    """Score a recorded run of the mapping agents on the held-out share; exits 1 below any bar."""
    with db.connect() as conn:
        conn.read_only = True
        r = cli_map.evaluate(conn, recorded_ask(recorded))
    _curriculum_map(r)


def _eval_materials_read(version: int, *_: object) -> None:
    """materials_read: what code let through from the model's readings of marked requests (M1-16)."""
    with db.connect() as conn:
        try:
            scores = materials_read_eval.evaluate(conn, version or None)
        except materials_read_eval.NoGold as e:
            typer.echo(f"NO GOLD  {e}", err=True)
            raise typer.Exit(1)
        except LLMError as e:
            conn.commit()
            typer.echo(f"MODEL  {e}", err=True)
            raise typer.Exit(1)
        conn.commit()  # the flow_run rows: what the eval spent; nothing else is written
    typer.echo("  " + " · ".join(f"{k} {v:.3f}" for k, v in scores.items()))
    held("materials_read", scores)


def _eval_gold(purpose: str, run, version: int) -> None:
    """A prompt scored against the school's own links by its command's gold run (CP-51, CP-52), held to its bars."""
    try:
        scores = run(version)
    except LLMError as e:
        typer.echo(f"MODEL  {e}", err=True)
        raise typer.Exit(1)
    typer.echo("  " + " · ".join(f"{k} {v:.3f}" for k, v in scores.items()))
    held(purpose, scores)


# the scorers `engine eval` hands (version, dev, validate_version); most use only the version they score
def _eval_objective_suggest(version: int, *_: object) -> None:
    """objective_suggest: the fixed cases answered once each; a case passes every check by code and holds a word it must."""
    with db.connect() as conn:
        try:
            r = objective_suggest.evaluate(conn, version or None)
        except LLMError as e:
            conn.commit()
            typer.echo(f"MODEL  {e}", err=True)
            raise typer.Exit(1)
        conn.commit()  # the flow_run rows: what the eval spent; nothing else is written
    for row in r["rows"]:
        typer.echo(
            f"  {'OK' if not row['problems'] else 'MISS':<5}{row['case']:<10}{row['title']}"
            + (f"  ({'; '.join(row['problems'])})" if row["problems"] else "")
        )
    typer.echo(f"objective_suggest v{version or 'active'}: {r['passed']}/{r['n']} passed")
    return held(objective_suggest.PURPOSE, {"passed": of(r["passed"], r["n"])})


def _eval_notice_draft(version: int, *_: object) -> None:
    """notice_draft: the fixed cases answered once each; a case passes every check by code and carries the words it must."""
    with db.connect() as conn:

        def model(vars_: dict, v: int | None) -> dict:
            return llm.generate(conn, notice_draft.PURPOSE, vars_, version=v, about="notice")

        try:
            r = notice_draft.evaluate(model, version or None)
        except LLMError as e:
            conn.commit()
            typer.echo(f"MODEL  {e}", err=True)
            raise typer.Exit(1)
        conn.commit()  # the flow_run rows: what the eval spent; nothing else is written
    for row in r["rows"]:
        typer.echo(
            f"  {'OK' if not row['problems'] else 'MISS':<5}{row['case']:<18}{row['title']}"
            + (f"  ({'; '.join(row['problems'])})" if row["problems"] else "")
        )
    typer.echo(f"notice_draft v{version or 'active'}: {r['passed']}/{r['n']} passed")
    return held(notice_draft.PURPOSE, {"passed": of(r["passed"], r["n"])})


def _eval_playbook_draft(version: int, *_: object) -> None:
    """playbook_draft: the fixed cases answered once each; a case passes every check by code and carries the words it must."""
    with db.connect() as conn:

        def model(vars_: dict, v: int | None) -> dict:
            return llm.generate(conn, playbook_draft.PURPOSE, vars_, version=v, about="playbook")

        try:
            r = playbook_draft.evaluate(model, version or None)
        except LLMError as e:
            conn.commit()
            typer.echo(f"MODEL  {e}", err=True)
            raise typer.Exit(1)
        conn.commit()  # the flow_run rows: what the eval spent; nothing else is written
    for row in r["rows"]:
        typer.echo(
            f"  {'OK' if not row['problems'] else 'MISS':<5}{row['case']:<22}{row['title']}"
            + (f"  ({'; '.join(row['problems'])})" if row["problems"] else "")
        )
    typer.echo(f"playbook_draft v{version or 'active'}: {r['passed']}/{r['n']} passed")
    return held(playbook_draft.PURPOSE, {"passed": of(r["passed"], r["n"])})


def _eval_work_ask(version: int, *_: object) -> None:
    """work_ask: the fixed cases answered once each; a case passes every check by code and holds the words it must."""
    with db.connect() as conn:

        def model(vars_: dict, v: int | None) -> dict:
            return llm.generate(conn, work_ask.PURPOSE, vars_, version=v, about="ask")

        try:
            r = work_ask.evaluate(model, version or None)
        except LLMError as e:
            conn.commit()
            typer.echo(f"MODEL  {e}", err=True)
            raise typer.Exit(1)
        conn.commit()  # the flow_run rows: what the eval spent; nothing else is written
    for row in r["rows"]:
        typer.echo(
            f"  {'OK' if not row['problems'] else 'MISS':<5}{row['case']:<22}{row['title']}"
            + (f"  ({'; '.join(row['problems'])})" if row["problems"] else "")
        )
    typer.echo(f"work_ask v{version or 'active'}: {r['passed']}/{r['n']} passed")
    return held(work_ask.PURPOSE, {"passed": of(r["passed"], r["n"])})


def _eval_one_to_one_draft(version: int, *_: object) -> None:
    """one_to_one_draft: the fixed talks answered once each; a case passes every check by code and holds the actions and words it must."""
    with db.connect() as conn:

        def model(vars_: dict, v: int | None) -> dict:
            return llm.generate(conn, one_to_one.PURPOSE, vars_, version=v, about="one_to_one")

        try:
            r = one_to_one.evaluate(model, version or None)
        except LLMError as e:
            conn.commit()
            typer.echo(f"MODEL  {e}", err=True)
            raise typer.Exit(1)
        conn.commit()  # the flow_run rows: what the eval spent; nothing else is written
    for row in r["rows"]:
        typer.echo(
            f"  {'OK' if not row['problems'] else 'MISS':<5}{row['case']:<22}{row['title']}"
            + (f"  ({'; '.join(row['problems'])})" if row["problems"] else "")
        )
    typer.echo(f"one_to_one_draft v{version or 'active'}: {r['passed']}/{r['n']} passed")
    return held(one_to_one.PURPOSE, {"passed": of(r["passed"], r["n"])})


BY_VERSION = {
    work_ask.PURPOSE: _eval_work_ask,
    notice_draft.PURPOSE: _eval_notice_draft,
    playbook_draft.PURPOSE: _eval_playbook_draft,
    one_to_one.PURPOSE: _eval_one_to_one_draft,
    generate.PURPOSE: _eval_english_generate,
    objective_suggest.PURPOSE: _eval_objective_suggest,
    story_shape.PURPOSE: _eval_story_shape,
    assessment_note.PURPOSE: _eval_assessment_note,
    cli_map.PURPOSE: _eval_curriculum_map,
    materials_read_eval.PURPOSE: _eval_materials_read,
    # inactive at v1: `engine eval lo_skill_match --version 1`; plan_line_kind scores v1 unless told otherwise, as its command
    lo_match.PURPOSE: lambda version, *_: _eval_gold(lo_match.PURPOSE, cli_lo_match.gold_scores, version),
    stmt_match.PURPOSE: lambda version, *_: _eval_gold(
        stmt_match.PURPOSE, cli_stmt_match.gold_scores, version
    ),
    plan_author.PURPOSE: lambda version, *_: _eval_gold(
        plan_author.PURPOSE, cli_plan_author.gold_scores, version or 1
    ),
}
