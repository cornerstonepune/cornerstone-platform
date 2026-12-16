"""`engine curriculum shapes-live`: the code-written question kinds of ADR 0244 and 0245 (shapes, symmetry, angles, odd
and even, patterns, time, data, length; G1 to G3) put where a paper can draw them, in one transaction:

0. their own seed rows, and no other (live runs only `engine load --settings`, which never adds a skill): the
   mistakes the sets name, the 23 sets (a trigger gives each its four levels), their topics and the type `figure`;
1. each set's levels filled from its own generator to the seed's `min_items` (no model: `bank.fill_native`);
2. the one question type `figure` approved, by `--by`;
3. every level of those sets confirmed, by `--by` (a level unconfirmed is never drawn);
4. each kind of question (set, template) linked live to its set's objective (`question_objective`), checked by `--by`
   and signed by the member of staff that email names: the objective is the set's, fixed in `geometry_kinds.SETS`.

Without `--apply` it fills nothing and says what it would do. Running it again only tops up and adds what is missing.
"""

from typing import Any

import typer

from engine.assess import geometry_kinds as GK
from engine.core import db, loaders, question_formats, settings
from engine.w1_bank import bank, question_types
from engine.w1_bank.cli_map import staff_of

MADE_BY = "code:shapes-live v1"


def _own_seed() -> tuple[set[str], set[str]]:
    sets = [s for s in settings.seed("skill_sets.json", "skill_sets") if s["code"] in GK.SETS]
    return {s["code"] for s in sets}, set(GK.MISTAKES) | {m for s in sets for m in s["misconception_codes"]}


def missing(conn: db.Conn) -> list[str]:
    codes, _ = _own_seed()
    have = {r["code"] for r in conn.execute("select code from skill where code = any(%s)", (list(codes),))}
    return sorted(codes - have)


def seed(conn: db.Conn, tenant: db.Id) -> int:
    """Only this work's rows from the seed, inserted as `engine load` would; returns the sets that were missing."""
    codes, mistakes = _own_seed()
    gone = len(missing(conn))
    loaders.load_some(conn, tenant, codes, mistakes)
    for i, t in enumerate(settings.seed("topics.json", "topics")):
        mine = [c for c in t["skill_sets"] if c in codes]
        if not mine:
            continue
        conn.execute(
            "insert into topic (tenant_id, code, subject_code, name, ord) values (%s,%s,%s,%s,%s)"
            " on conflict (tenant_id, code) do nothing",
            (tenant, t["code"], t["subject"], t["name"], i),
        )
        conn.execute(
            "update skill set topic_code = %s where tenant_id = %s and code = any(%s)",
            (t["code"], tenant, mine),
        )
    figure = [q for q in settings.seed("question_types.json", "question_types") if q["code"] == "figure"]
    question_formats.load_types(conn, tenant, lambda _n, _k: figure)
    return gone


def _want(conn: db.Conn, code: str, level: str) -> int:
    row = conn.execute(
        "select (difficulty -> %s ->> 'min_items')::int as n from skill where code = %s", (level, code)
    ).fetchone()
    return int(row["n"]) if row and row["n"] is not None else 0


def _have(conn: db.Conn, code: str, level: str) -> int:
    row = conn.execute(
        "select count(*)::int as n from item where skill_set_code = %s and difficulty = %s and status = 'active'",
        (code, level),
    ).fetchone()
    return int(row["n"]) if row else 0


def fill(conn: db.Conn, write: bool) -> dict[str, Any]:
    """Each set and level topped up to its seed's number; {set level: (had, added)}."""
    out: dict[str, Any] = {}
    for code in GK.SETS:
        for level in GK.LEVELS:
            had, want = _have(conn, code, level), _want(conn, code, level)
            added = 0
            if write and had < want:
                counts, _ = bank.fill_native(conn, code, level, want - had)
                added = int(counts.get("accepted", 0))
            out[f"{code} {level}"] = (had, added, want)
    return out


def confirm(conn: db.Conn, by: str) -> int:
    return conn.execute(
        "update skill_level set confirmed_by = %s, confirmed_at = now() where skill_code = any(%s)"
        " and confirmed_by is null",
        (by, list(GK.SETS)),
    ).rowcount


def link(conn: db.Conn, tenant: db.Id, signer: db.Id, by: str) -> int:
    """One live link per kind of question not yet linked; its objective is its set's."""
    n = 0
    kinds = conn.execute(
        "select distinct skill_set_code, template from item where skill_set_code = any(%s) and template is not null",
        (list(GK.SETS),),
    ).fetchall()
    for k in kinds:
        lo = GK.SETS[k["skill_set_code"]][1]
        n += conn.execute(
            "insert into question_objective (tenant_id, skill_set_code, template, lo_code, reason, status, made_by,"
            " checked_by, signed_by, signed_at) select %s, %s, %s, %s, %s, 'live', %s, %s, %s, now()"
            " where not exists (select 1 from question_objective where tenant_id = %s and skill_set_code = %s"
            " and template = %s and status not in ('retired', 'sent_back'))",
            (tenant, k["skill_set_code"], k["template"], lo, "the set's own objective (ADR 0244/0245)", MADE_BY, by,
             signer, tenant, k["skill_set_code"], k["template"]),
        ).rowcount  # fmt: skip
    return n


def register(app: typer.Typer) -> None:
    @app.command("shapes-live")
    def shapes_live(
        write: bool = typer.Option(
            False, "--apply", help="Fill, approve, confirm and link; default only counts"
        ),
        by: str = typer.Option("", "--by", help="Email of the person whose OK this is (with --apply)"),
    ) -> None:
        """Puts the shape, time, data and length questions (ADR 0244, 0245) where papers can draw them. No model."""
        if write and not by.strip():
            raise typer.BadParameter("--by is required with --apply: every approval keeps who gave it")
        with db.connect() as conn:
            tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
            if write:
                typer.echo(f"  sets added from the seed: {seed(conn, tenant)}")
            else:
                typer.echo(f"  sets not yet in the database: {len(missing(conn))}")
            report = fill(conn, write)
            for key, (had, added, want) in report.items():
                typer.echo(f"  {key:<28} had {had:>4}  added {added:>4}  wanted {want:>4}")
            if not write:
                typer.echo("(dry: nothing written)")
                return
            signer = staff_of(conn, by)
            typer.echo(f"  question type figure: {question_types.approve(conn, 'figure', by)}")
            typer.echo(f"  levels confirmed: {confirm(conn, by)}")
            typer.echo(f"  kinds linked live: {link(conn, tenant, signer, by)}")
            conn.commit()
