"""`engine curriculum retag`: each answered question of the subject tagged to one objective by its own numbers and words,
by code, no model (ADR 0224). A question's kind once decided its objective for all its questions; a 2-digit sum and a
3-digit sum of one kind went to the same place, and old-paper place-value questions sat under an estimating skill.

Config `curriculum.item_tags` names the objective for each case. Only questions whose objective changes get a row
(`item_objective_tag`); a question no rule reads keeps its kind's link. `--apply` writes the rows live, signed by the
subject's named signer, under one `flow_run`; `--revert <run>` retires them."""

import re
import uuid
from collections import Counter
from dataclasses import dataclass

import typer
from psycopg.types.json import Jsonb

from engine.core import db, history, settings
from engine.w1_bank.cli_map import staff_of

FLOW = "curriculum.retag"
MADE_BY = "code:retag v1"


@dataclass
class Question:
    item_id: str
    spec: dict
    template: str
    words: str
    lo_now: str | None
    answers: int


@dataclass
class Move:
    item_id: str
    lo_now: str | None
    lo_new: str
    rule: str
    answers: int


def _nums(text: str) -> list[int]:
    return [int(x.replace(",", "")) for x in re.findall(r"\d[\d,]*", text or "")]


def _size(nums: list[int]) -> int:
    top = max(nums) if nums else 0
    return min(len(str(abs(top))), 5)


def _sum_case(a: int, b: int, op: str, layout: str | None, missing: bool) -> str:
    big, small = max(len(str(a)), len(str(b))), min(len(str(a)), len(str(b)))
    if missing:
        return "missing_4d" if big >= 4 else "missing"
    p = "add" if op == "+" else "sub"
    if big >= 4:
        return f"{p}_4d"
    if (p == "add" and big == 1) or (p == "sub" and max(a, b) <= 20):
        return f"{p}_facts"
    if big == 2 and 10 in ((a, b) if p == "add" else (b,)):
        return f"{p}_10"
    if big == 2 and p == "sub":
        return "sub_2d"
    if big == 2:
        return "add_2d2d" if small == 2 else f"add_2d1d_{'column' if layout == 'column' else 'row'}"
    return f"{p}_3d3d" if small == 3 else f"{p}_3d_small"


def case_of(q: Question, rules: list[list]) -> tuple[str | None, str]:
    """The case a question is (a key of config `objectives`) and the rule that read it; (None, '') when none does."""
    s = q.spec or {}
    if s.get("a") is not None and s.get("b") is not None and s.get("op") in ("+", "-", "−"):
        a, b = int(s["a"]), int(s["b"])
        if q.template.startswith("WP"):
            return ("word_20" if max(a, b) <= 20 else "word"), "a word problem's numbers"
        missing = s.get("kind") == "missing" or "MISSING" in q.template
        return _sum_case(a, b, "+" if s["op"] == "+" else "-", s.get("layout"), missing), "the sum's numbers"
    text = q.words or ""
    for rx, case, sized in rules:
        if re.search(rx, text, re.IGNORECASE):
            return (
                f"{case}_{_size(_nums(text)[:1] if case == 'round' else _nums(text))}" if sized else case
            ), f"the words /{rx}/"
    if ("___" in text or "[ ]" in text) and re.search(r"[+−-]", text) and _nums(text):
        return ("missing_4d" if _size(_nums(text)) >= 4 else "missing"), "a missing-number sentence"
    return None, ""


def moves(questions: list[Question], cfg: dict) -> list[Move]:
    out = []
    for q in questions:
        case, rule = case_of(q, cfg["text_rules"])
        new = cfg["objectives"].get(case) if case else None
        if new and new != q.lo_now:
            out.append(Move(q.item_id, q.lo_now, new, f"{case}: {rule}", q.answers))
    return out


def answered(conn: db.Conn, t: db.Id, subject: str) -> list[Question]:
    rows = conn.execute(
        "select i.id::text as item_id, i.spec, i.template, coalesce(i.spec->>'question', i.spec->>'expr', i.stem, '') as words,"
        " e.lo_code, count(*)::int as n from evidence_objective e join item_result r on r.id = e.item_result_id"
        " join item i on i.id = r.item_id left join learning_objective lo on lo.tenant_id = e.tenant_id and lo.code = e.lo_code"
        " where e.tenant_id = %s and (lo.subject_code = %s or e.lo_code is null)"
        " group by 1, 2, 3, 4, 5 order by 1",
        (t, subject),
    ).fetchall()
    return [
        Question(r["item_id"], r["spec"], r["template"] or "", r["words"], r["lo_code"], r["n"]) for r in rows
    ]


def reach(questions: list[Question], ms: list[Move]) -> Counter:
    """Answers on each objective after the moves."""
    to = {m.item_id: m.lo_new for m in ms}
    out: Counter = Counter()
    for q in questions:
        if lo := to.get(q.item_id, q.lo_now):
            out[lo] += q.answers
    return out


def apply(conn: db.Conn, t: db.Id, ms: list[Move], signer: db.Id, by: str) -> str:
    history.by(conn, f"engine:retag {by}")
    run = db.one(
        conn,
        "insert into flow_run (tenant_id, flow, trigger, status, finished_at, request, result)"
        " values (%s, %s, 'cli', 'ok', now(), %s, %s) returning id",
        (t, FLOW, Jsonb({"by": by}), Jsonb({"tagged": len(ms), "answers": sum(m.answers for m in ms)})),
    )["id"]
    for m in ms:
        conn.execute(
            "update item_objective_tag set status = 'retired', updated_at = now() where item_id = %s and status <> 'retired'",
            (m.item_id,),
        )
        conn.execute(
            "insert into item_objective_tag (tenant_id, item_id, lo_code, rule, status, run_id, made_by, signed_by, signed_at)"
            " values (%s, %s, %s, %s, 'live', %s, %s, %s, now())",
            (t, m.item_id, m.lo_new, m.rule, run, MADE_BY, signer),
        )
    return str(run)


def revert(conn: db.Conn, t: db.Id, run: uuid.UUID) -> int:
    return conn.execute(
        "update item_objective_tag set status = 'retired', updated_at = now() where tenant_id = %s and run_id = %s"
        " and status <> 'retired'",
        (t, run),
    ).rowcount


def _report(questions: list[Question], ms: list[Move]) -> None:
    before = reach(questions, [])
    after = reach(questions, ms)
    typer.echo(
        f"{len(ms)} questions move, {sum(m.answers for m in ms)} answers; objectives with answers {len(before)} -> {len(after)}"
    )
    for (a, b), n in Counter((m.lo_now, m.lo_new) for m in ms for _ in range(m.answers)).most_common(30):
        typer.echo(f"  {n:4} {a} -> {b}")


def register(app: typer.Typer) -> None:
    @app.command("retag")
    def retag_(
        write: bool = typer.Option(
            False, "--apply", help="Write the tags live, signed by --by (the subject's signer)"
        ),
        by: str = typer.Option("", "--by", help="Email of the subject's named signer (with --apply)"),
        undo: str = typer.Option("", "--revert", help="Retire every tag of this run id"),
    ) -> None:
        """Each answered question to one objective by its own numbers and words (ADR 0224). No model is called."""
        if write and not by.strip():
            raise typer.BadParameter("--by is required with --apply: every tag keeps who signed it")
        with db.connect() as conn:
            t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
            if undo:
                history.by(conn, f"engine:retag {by or 'revert'}")
                typer.echo(f"{revert(conn, t, uuid.UUID(undo))} tags retired")
                conn.commit()
                return
            cfg = settings.config(conn, "curriculum.item_tags", tenant=t) or {}
            qs = answered(conn, t, cfg["subject"])
            ms = moves(qs, cfg)
            _report(qs, ms)
            if not write:
                typer.echo("(dry: nothing recorded)")
                return
            signer = staff_of(conn, by)
            named = settings.config(conn, f"curriculum.signer.{cfg['subject']}", tenant=t)
            if not named or str(named) != str(signer):
                typer.echo("only the subject's named signer can make tags live", err=True)
                raise typer.Exit(2)
            typer.echo(f"run {apply(conn, t, ms, signer, by)}")
            conn.commit()
