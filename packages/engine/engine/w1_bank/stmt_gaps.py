"""#1346: the statements of an outside framework no objective of their level's grades holds, and the objectives that
fill them (`engine curriculum stmt-gaps`, `cli_stmt_match.py`). No model is called; the statements' words stay in the
database, so nothing here prints more than a code."""

import uuid
from dataclasses import dataclass

from psycopg import sql
from psycopg.errors import ForeignKeyViolation
from psycopg.types.json import Jsonb

from engine.core import db, history, settings, stmt_scope
from engine.w1_bank import apply_seed, lo_write
from engine.w1_bank.seed_activity import by_a_person
from engine.w1_bank.stmt_match import RELATIONS, subject_of

GAP_FLOW = "curriculum.stmt-gaps"  # a run of its own: `revert-seed` does not know a link, so it must not read this one


@dataclass(frozen=True)
class Gap:
    framework: str
    code: str
    level: str
    area: str
    text: str
    subject: str | None


def _live_links(conn: db.Conn, tenant: db.Id, framework: str) -> dict[str, list[tuple[str, str | None]]]:
    """{statement code: [(band, subject) of each live objective holding it as meets, partly_meets or extends]}."""
    out: dict[str, list[tuple[str, str | None]]] = {}
    for r in conn.execute(
        "select o.statement_code, l.band, l.subject_code from objective_statement o join learning_objective l"
        " on l.tenant_id = o.tenant_id and l.code = o.lo_code where o.tenant_id = %s and o.framework_code = %s"
        " and o.relation = any(%s) and not l.retired",
        (tenant, framework, list(RELATIONS)),
    ):
        out.setdefault(r["statement_code"], []).append((r["band"], r["subject_code"]))
    return out


def unlinked_bands(conn: db.Conn, tenant: db.Id, framework: str) -> list[str]:
    """The bands `stmt.band_level` holds against one of the framework's in-scope levels that have no link to it at all
    yet: `stmt-match --band <band>` has not run, so every statement would look like a gap."""
    levels = set((settings.config(conn, "stmt.scope", {}).get(framework) or {}).get("levels") or [])
    held = {b for ls in _live_links(conn, tenant, framework).values() for b, _ in ls}
    mapped = settings.config(conn, "stmt.band_level", {})
    return sorted(b for b, lv in mapped.items() if levels & set(lv) and b not in held)


def gaps(conn: db.Conn, tenant: db.Id, framework: str) -> list[Gap]:
    """The statements goal a8 counts (`stmt_scope.scoped_levels`: `stmt.scope` levels some `curriculum.scope` grade maps to)
    that no live objective of an in-scope grade holds, in a grade whose `stmt.band_level` list has the statement's level,
    of the statement's subject. A statement with a gap reason (`curriculum.gap.statement.<code>`, as a8 counts it) is a gap
    on purpose, not listed. One with no words loaded is listed too (a8 counts it); `unworded` sets it aside."""
    rule = settings.config(conn, "stmt.scope", {}).get(framework)
    if not rule:
        return []
    mapped = settings.config(conn, "stmt.band_level", {})
    grades = set(stmt_scope.scope_grades(conn))
    reasoned = set(stmt_scope.reasons(conn, "curriculum.gap.statement."))
    links = _live_links(conn, tenant, framework)
    out: list[Gap] = []
    for r in conn.execute(
        "select code, text, area, level_code from framework_statement where tenant_id = %s and framework_code = %s"
        " and kind = any(%s) and level_code = any(%s) order by ord nulls last, code",
        (tenant, framework, rule["kinds"], stmt_scope.scoped_levels(conn, rule)),
    ):
        subject = subject_of(conn, framework, r["area"])
        held = any(
            b in grades and r["level_code"] in mapped.get(b, []) and (subject is None or sub == subject)
            for b, sub in links.get(r["code"], [])
        )
        if not held and r["code"] not in reasoned:
            out.append(Gap(framework, r["code"], r["level_code"], r["area"] or "", r["text"] or "", subject))
    return out


def unworded(found: list[Gap]) -> tuple[list[Gap], list[Gap]]:
    """→ (gaps with words, gaps with no words loaded): nothing is made for the second."""
    return [g for g in found if g.text.strip()], [g for g in found if not g.text.strip()]


def homes(conn: db.Conn) -> dict[str, str]:
    """`stmt.gap_home`: {level: the band whose new objectives hold it}, only where that band's `stmt.band_level` list
    holds the level (a home that does not would leave the gap open and make a copy at every run)."""
    mapped = settings.config(conn, "stmt.band_level", {})
    return {lv: b for lv, b in settings.config(conn, "stmt.gap_home", {}).items() if lv in mapped.get(b, [])}


def by_home(conn: db.Conn, found: list[Gap]) -> tuple[dict[str, list[Gap]], list[Gap]]:
    """→ ({band: its gaps}, the gaps whose level has no home)."""
    home, placed, left = homes(conn), {}, []
    for g in found:
        if g.level in home:
            placed.setdefault(home[g.level], []).append(g)
        else:
            left.append(g)
    return placed, left


def fill(
    conn: db.Conn, tenant: db.Id, run: uuid.UUID, placed: dict[str, list[Gap]], by: str
) -> tuple[int, list[str]]:
    """One new machine objective in the home band for each gap (title: the statement's own line, for `lo-write --grade`
    to rewrite), held by it as `meets`; one `flow_run` row keeps what was made. → (made, the codes it could not make)."""
    history.by(conn, f"engine:stmt-gaps {by}")
    rep, links, undone = apply_seed.Report(), [], []
    for band, items in sorted(placed.items()):
        for g in items:
            had = conn.execute(
                "select subject from learning_objective where tenant_id = %s and band = %s and subject_code = %s limit 1",
                (tenant, band, g.subject),
            ).fetchone()
            if (
                g.subject is None or had is None or not g.text.strip()
            ):  # no subject to file it under, none the band already teaches, or no words to write from
                undone.append(g.code)
                continue
            # each one is inserted at once, so the database's highest already counts it: adding a count of those made
            # as well skipped 1, 2, 3 ... numbers between codes (N156, N158, N161 on live)
            code = lo_write._next_code(conn, tenant, band, 0)
            apply_seed.new_lo(conn, tenant, {"code": code, "band": band, "subject_code": g.subject,
                "subject_given": had["subject"], "unit": g.area.rsplit(" · ", 1)[-1], "title": g.text}, rep)  # fmt: skip
            conn.execute(
                "update learning_objective set source_text = %s where tenant_id = %s and code = %s",
                (f"{g.framework} {g.code}", tenant, code),
            )
            conn.execute(
                "insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, source, proposal_id)"
                " values (%s,%s,%s,%s,'meets','machine',%s)",
                (tenant, code, g.framework, g.code, run),
            )
            links.append({"lo": code, "framework": g.framework, "statement": g.code, "band": band})
    conn.execute(
        "insert into flow_run (id, tenant_id, flow, trigger, status, finished_at, request, result)"
        " values (%s, %s, %s, 'engine', 'ok', now(), %s, %s)",
        (run, tenant, GAP_FLOW, Jsonb({"by": by, "kind": "stmt_gaps"}), Jsonb({"made": links})),
    )
    return len(links), undone


def _cascades(conn: db.Conn, tenant: db.Id, lo: str) -> bool:
    """True when a row of any table whose foreign key to `learning_objective` is `on delete cascade` points at `lo`."""
    for c in conn.execute(
        "select c.conrelid::regclass::text as tbl, (select attname from pg_attribute where attrelid = c.conrelid"
        " and attnum = c.conkey[1]) as tcol, (select attname from pg_attribute where attrelid = c.conrelid"
        " and attnum = c.conkey[2]) as lcol from pg_constraint c where c.contype = 'f' and c.confdeltype = 'c'"
        " and c.confrelid = 'learning_objective'::regclass"
    ).fetchall():
        if conn.execute(
            sql.SQL("select 1 from {} where {} = %s and {} = %s limit 1").format(
                sql.SQL(c["tbl"]), sql.Identifier(c["tcol"]), sql.Identifier(c["lcol"])
            ),
            (tenant, lo),
        ).fetchone():
            return True
    return False


def revert_gaps(conn: db.Conn, tenant: db.Id, run: uuid.UUID) -> tuple[int, list[str]]:
    """Undo one `fill`: its links and the objectives it made, each only where no person has edited the objective since
    and nothing else holds it: no other link, and no row of a table whose foreign key to the objective cascades on delete
    (`learning_objective_skill`, `activity_objective`), which a delete would take silently. → (objectives removed, the
    codes kept and why they are kept)."""
    got = conn.execute(
        "select result from flow_run where id = %s and tenant_id = %s and flow = %s", (run, tenant, GAP_FLOW)
    ).fetchone()
    if not got:
        raise ValueError(f"{run} is not a run of {GAP_FLOW}")
    removed, kept = 0, []
    for m in got["result"]["made"]:
        lo = conn.execute(
            "select source from learning_objective where tenant_id = %s and code = %s", (tenant, m["lo"])
        ).fetchone()
        if lo is None:
            continue
        if lo["source"] != "machine" or by_a_person(conn, tenant, "learning_objective", m["lo"]):
            kept.append(f"{m['lo']} (a person has edited it)")
            continue
        if _cascades(conn, tenant, m["lo"]):
            kept.append(f"{m['lo']} (something else holds it)")
            continue
        try:
            with conn.transaction():  # a savepoint: anything else that holds the objective keeps it
                conn.execute(
                    "delete from objective_statement where tenant_id = %s and lo_code = %s and proposal_id = %s",
                    (tenant, m["lo"], run),
                )
                conn.execute(
                    "delete from learning_objective where tenant_id = %s and code = %s", (tenant, m["lo"])
                )
            removed += 1
        except ForeignKeyViolation:
            kept.append(f"{m['lo']} (something else holds it)")
    return removed, kept
