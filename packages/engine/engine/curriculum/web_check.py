"""`engine curriculum web-check --strand <S>`: a model reads each proposed link of the maths web as its second reader (ADR 0225).

Code made the links (ADR 0223, `made_by` code); a model checks them, so the maker is never the checker. The model is sent the
two objectives' words and the link's kind, nothing about any child. `--gold` scores the reader on the labelled links of
config `curriculum.web.check.gold` (catch = wrong links sent back, clean = right links kept) and exits 1 below the bar. Without
`--apply` the live links are read and the verdicts printed, nothing written. `--apply` marks each proposed link `checked` or
`sent_back`, and only with the prompt's active version: a version becomes active once its gold score meets the bar."""

import json
from dataclasses import dataclass

import typer

from engine.adapters import llm
from engine.core import db, history, settings

PURPOSE = "objective_link_check"


@dataclass
class Case:
    id: str
    from_code: str
    to_code: str
    kind: str
    expect: str | None = None  # keep / send_back, on a gold case only


def _cfg(conn: db.Conn, t: db.Id) -> dict:
    return ((settings.config(conn, "curriculum.web", tenant=t) or {}).get("check")) or {}


def _texts(conn: db.Conn, t: db.Id, codes: set[str]) -> dict[str, tuple[int, str]]:
    rows = conn.execute(
        "select lo.code, lo.title, g.ord from learning_objective lo join grade g on g.tenant_id = lo.tenant_id and g.code = lo.band"
        " where lo.tenant_id = %s and lo.code = any(%s)",
        (t, sorted(codes)),
    ).fetchall()
    return {r["code"]: (r["ord"], r["title"]) for r in rows}


def lines(cases: list[Case], texts: dict[str, tuple[int, str]]) -> str:
    """The links as the prompt reads them: id, kind, then the first and second objective with grade and words."""
    out = []
    for c in cases:
        (gf, tf), (gt, tt) = texts[c.from_code], texts[c.to_code]
        out.append(f"id {c.id} | {c.kind}\n  FIRST (grade {gf}): {tf}\n  SECOND (grade {gt}): {tt}")
    return "\n".join(out)


def score(cases: list[Case], verdicts: dict[str, str]) -> dict:
    """catch = share of send_back cases sent back; clean = share of keep cases kept. A case with no verdict counts wrong."""
    bad = [c for c in cases if c.expect == "send_back"]
    good = [c for c in cases if c.expect == "keep"]
    caught = sum(verdicts.get(c.id) == "send_back" for c in bad)
    kept = sum(verdicts.get(c.id) == "keep" for c in good)
    return {
        "catch": round(caught / len(bad), 3) if bad else None,
        "clean": round(kept / len(good), 3) if good else None,
        "missed": [c.id for c in cases if verdicts.get(c.id) != c.expect],
    }


def meets(s: dict, bar: dict) -> bool:
    return all(s[k] is not None and s[k] >= v for k, v in bar.items())


def read(
    conn: db.Conn, t: db.Id, cases: list[Case], batch: int, version: int | None, stage: str | None = None
) -> tuple[dict, dict, set]:
    """Asks the model batch by batch; returns (verdict by id, why by id, models that answered). Each call is its own flow_run."""
    texts = _texts(conn, t, {c.from_code for c in cases} | {c.to_code for c in cases})
    verdict, why, models = {}, {}, set()
    for i in range(0, len(cases), batch):
        part = cases[i : i + batch]
        meta: dict = {}
        out = llm.generate(
            conn,
            PURPOSE,
            {"links": lines(part, texts)},
            version=version,
            meta=meta,
            about=f"links {i + 1}-{i + len(part)}",
            stage=stage,
        )
        conn.commit()  # the paid answer is kept even if a later batch fails
        models.add(meta.get("model"))
        ids = {c.id for c in part}
        for v in out["verdicts"]:
            if v["id"] in ids:
                verdict[v["id"]], why[v["id"]] = v["verdict"], v["why"]
    return verdict, why, models


def gold(conn: db.Conn, t: db.Id) -> list[Case]:
    doc = json.loads((settings.SEED / _cfg(conn, t)["gold"]).read_text())
    return [Case(f"g{n}", c["from"], c["to"], c["kind"], c["expect"]) for n, c in enumerate(doc["cases"], 1)]


def proposed(conn: db.Conn, t: db.Id, codes: list[str]) -> list[Case]:
    rows = conn.execute(
        "select id, from_code, to_code, kind from objective_link where tenant_id = %s and status = 'proposed'"
        " and from_code = any(%s) order by from_code, to_code, kind",
        (t, codes),
    ).fetchall()
    return [Case(str(r["id"]), r["from_code"], r["to_code"], r["kind"]) for r in rows]


def apply(conn: db.Conn, verdict: dict[str, str], models: set, by: str) -> dict[str, int]:
    """Marks each read link; `checked_by` names the model, so a checked link says who checked it (never the code that made it)."""
    history.by(conn, f"engine:web-check {by}")
    who = "model:" + "+".join(sorted(m for m in models if m))
    n = {"checked": 0, "sent_back": 0}
    for lid, v in verdict.items():
        status = "checked" if v == "keep" else "sent_back"
        n[status] += conn.execute(
            "update objective_link set status = %s, checked_by = %s, checked_at = now() where id = %s and status = 'proposed'",
            (status, who, lid),
        ).rowcount
    return n


def _gold_run(conn: db.Conn, t: db.Id, version: int | None, stage: str | None) -> None:
    cfg = _cfg(conn, t)
    cases = gold(conn, t)
    verdict, why, models = read(conn, t, cases, cfg.get("batch", 20), version, stage)
    s = score(cases, verdict)
    typer.echo(
        f"gold: {len(cases)} links, catch {s['catch']}, clean {s['clean']} (bar {cfg['bar']}), models {sorted(models)}"
    )
    by_id = {c.id: c for c in cases}
    for i in s["missed"]:
        c = by_id[i]
        typer.echo(
            f"  missed {c.from_code} {c.kind} {c.to_code}: wanted {c.expect}, said {verdict.get(i)} ({why.get(i, '')})"
        )
    if not meets(s, cfg["bar"]):
        raise typer.Exit(1)


def register(app: typer.Typer) -> None:
    @app.command("web-check")
    def web_check(
        strand: str = typer.Option(..., "--strand", help="A strand of config curriculum.web"),
        on_gold: bool = typer.Option(
            False, "--gold", help="Score the reader on the gold links; writes nothing"
        ),
        write: bool = typer.Option(
            False, "--apply", help="Mark the live proposed links checked or sent back"
        ),
        version: int | None = typer.Option(
            None, "--version", help="A prompt version to try (not with --apply)"
        ),
        stage: str | None = typer.Option(None, "--stage", help="The budget stage the calls are tagged with"),
        by: str = typer.Option("", "--by", help="Who runs it (needed with --apply)"),
    ) -> None:
        """The model second reader of the maths web (ADR 0225). Only objective words go to the model."""
        from engine.curriculum import web

        if write and (not by.strip() or version is not None):
            raise typer.BadParameter("--apply needs --by and the active prompt (no --version)")
        with db.connect() as conn:
            t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
            if on_gold:
                _gold_run(conn, t, version, stage)
                return
            w = web.build(conn, t, strand)
            cases = proposed(conn, t, list(w.nodes))
            verdict, why, models = read(conn, t, cases, _cfg(conn, t).get("batch", 20), version, stage)
            backs = [c for c in cases if verdict.get(c.id) == "send_back"]
            typer.echo(
                f"{len(cases)} proposed, {len(verdict)} read, {len(backs)} to send back, models {sorted(models)}"
            )
            for c in backs:
                typer.echo(f"  send back {c.from_code} {c.kind} {c.to_code}: {why.get(c.id, '')}")
            if not write:
                typer.echo("(dry: nothing written)")
                return
            typer.echo(f"written: {apply(conn, verdict, models, by)}")
            conn.commit()
