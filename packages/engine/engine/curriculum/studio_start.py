"""Starting a curriculum in the Studio (#1397, ADR 0211, drawing s2): a subject, a grade, a source (a framework already in
the library, or the school's own objectives) and the strands chosen become one `curriculum_build` row. Everything the
wizard offers is read from rows (subjects, grades, `framework` and its statements, `stmt.scope`, `stmt.band_level`), so a
second subject needs no code."""

from typing import Any, LiteralString

from psycopg.errors import UniqueViolation

from engine.core import db, settings, skill_spec
from engine.curriculum.studio import Refused
from engine.skills import spend
from engine.w1_bank import apply_seed, lo_write
from engine.w1_bank.stmt_match import RELATIONS

SOURCES = ("framework", "objectives")  # a textbook is a later slice
TO_GATE_1 = ("objectives", "link", "units")  # what Start runs: steps 3 to 5, then the chain waits at gate 1
ON_START_ONLY = ("objectives",)  # run by Start only: rerunning step 3 on its own from the run page is a later ticket


def begin(
    tenant: db.Id, by: db.Id, subject: str, grade: str, source_kind: str, source_ref: str,
    strands: list[str],
) -> str:  # fmt: skip
    """The build's row, committed on its own connection (the page then watches it); returns its id. Refused (409) when
    the school already builds that subject and grade from that source."""
    with db.connect() as conn:
        try:
            with conn.transaction():
                made = db.one(
                    conn,
                    "insert into curriculum_build (tenant_id, subject_code, grade, source_kind, source_ref, strands,"
                    " started_by) values (%s, %s, %s, %s, %s, %s, %s) returning id::text as id",
                    (tenant, subject, grade, source_kind, source_ref, strands, by),
                )["id"]
        except UniqueViolation as e:
            raise Refused(409, "This subject and grade is already being built from this source.") from e
        conn.commit()
    return made



# Step 3, write objectives (`objectives`): the build's statements no objective of its subject and grade holds yet become
# the machine's lines (the statement's words, under its strand's last part as heading, `source_text` naming it), then the
# learning-objective skill writes every line of the subject and grade not yet an objective, as `engine curriculum
# lo-write` does (`lo_write`), one line at a time.
SKILL = "learning-objective"

# The build's statements: the framework's, of the kinds its `stmt.scope` names, at the levels `stmt.band_level` gives the
# grade, in the strands chosen (every strand when none is), with words. Parameters: t, fw, kinds, levels, strands.
_STATEMENTS: LiteralString = (
    "select s.code, s.area, s.text from framework_statement s where s.tenant_id = %(t)s and s.framework_code = %(fw)s"
    " and s.kind = any(%(kinds)s::text[]) and s.level_code = any(%(levels)s::text[])"
    " and (cardinality(%(strands)s::text[]) = 0 or s.area = any(%(strands)s::text[]))"
    " and btrim(coalesce(s.text, '')) <> ''"
)
_ORDER: LiteralString = " order by s.ord nulls last, s.code"
# ... that no live objective of the subject and grade holds: made from it (`source_text`) or linked to it
_HELD: LiteralString = (
    " and not exists (select 1 from learning_objective l where l.tenant_id = s.tenant_id and l.band = %(grade)s"
    " and l.subject_code = %(subject)s and not l.retired and (l.source_text = s.framework_code || ' ' || s.code"
    " or exists (select 1 from objective_statement o where o.tenant_id = l.tenant_id and o.lo_code = l.code"
    " and o.framework_code = s.framework_code and o.statement_code = s.code and o.relation = any(%(relations)s::text[]))))"
)


def _params(conn: db.Conn, tenant: db.Id, b: dict[str, Any]) -> dict[str, Any]:
    rule = settings.config(conn, "stmt.scope", {}, tenant=tenant).get(b["source_ref"]) or {}
    return {
        "t": tenant,
        "fw": b["source_ref"],
        "kinds": rule.get("kinds") or ["learning_objective"],
        "levels": (settings.config(conn, "stmt.band_level", {}, tenant=tenant) or {}).get(b["grade"]) or [],
        "strands": list(b.get("strands") or []),
        "grade": b["grade"],
        "subject": b["subject_code"],
        "relations": list(RELATIONS),
    }


def statements(conn: db.Conn, tenant: db.Id, b: dict[str, Any], waiting: bool = False) -> list[dict[str, Any]]:
    """The build's statements (none for a build from the school's own objectives); `waiting`: only those no objective
    of the subject and grade holds yet."""
    if b["source_kind"] != "framework" or not b["source_ref"]:
        return []
    q: LiteralString = _STATEMENTS + _HELD + _ORDER if waiting else _STATEMENTS + _ORDER
    return [dict(r) for r in conn.execute(q, _params(conn, tenant, b)).fetchall()]


def make_lines(conn: db.Conn, tenant: db.Id, b: dict[str, Any], by: str) -> int:
    """Each waiting statement as a machine line of the subject and grade, for the skill to write. Returns how many."""
    rep, n = apply_seed.Report(), 0
    for st in statements(conn, tenant, b, waiting=True):
        code = lo_write._next_code(conn, tenant, b["grade"], 0)
        apply_seed.new_lo(conn, tenant, {"code": code, "band": b["grade"], "subject_code": b["subject_code"],
            "unit": (st["area"] or "").rsplit(" · ", 1)[-1], "title": st["text"]}, rep)  # fmt: skip
        conn.execute(
            "update learning_objective set source_text = %s where tenant_id = %s and code = %s",
            (f"{b['source_ref']} {st['code']}", tenant, code),
        )
        n += 1
    return n


def skill() -> dict[str, Any]:
    return skill_spec.read(settings.SEED / "skills" / SKILL)


def jobs(conn: db.Conn, tenant: db.Id, b: dict[str, Any], sk: dict[str, Any]) -> list[lo_write.Job]:
    """The subject and grade's lines not yet objectives, as `lo_write` builds its jobs."""
    return [
        j for j in lo_write.jobs(conn, tenant, b["grade"], sk["lists"]) if j["row"]["subject_code"] == b["subject_code"]
    ]


def price(conn: db.Conn, tenant: db.Id, b: dict[str, Any]) -> tuple[int, float, float]:
    """Step 3 by code, no call, nothing written: a line for each waiting statement and each line already waiting, each a
    writer and a checker call (`spend.price`), one in five retried (`lo_write.RETRY_SHARE`); the worst every one twice."""
    sk = skill()
    n = len(statements(conn, tenant, b, waiting=True)) + len(jobs(conn, tenant, b, sk))
    once = n * (spend.price(conn, sk, False) + spend.price(conn, sk, True))
    return n, once * (1 + lo_write.RETRY_SHARE), once * 2
