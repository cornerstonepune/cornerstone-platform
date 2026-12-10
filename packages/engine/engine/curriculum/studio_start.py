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


def library(
    conn: db.Conn, tenant: db.Id, subject: str = "", grade: str = "", framework: str = ""
) -> dict[str, Any]:
    """What the wizard offers, from rows: the school's subjects and grades; the subject's frameworks in the library (those
    `stmt.scope` files under it), each with its statements of the kinds in scope, the levels `stmt.band_level` gives the
    grade and how many statements that is; the framework's strands at those levels, each with its statement codes, its
    statements and how many of the subject and grade's objectives already hold one; and the subject and grade's own
    objectives and units."""
    subjects = [
        {"code": r["code"], "name": r["name"]}
        for r in conn.execute(
            "select code, coalesce(label, name) as name from subject where tenant_id = %s order by name", (tenant,)
        )
    ]
    grades = [
        dict(r) for r in conn.execute("select code, name from grade where tenant_id = %s order by ord", (tenant,))
    ]
    scope = settings.config(conn, "stmt.scope", {}, tenant=tenant) or {}
    levels = (settings.config(conn, "stmt.band_level", {}, tenant=tenant) or {}).get(grade) or []
    frameworks = []
    for r in conn.execute(
        "select code, name from framework where tenant_id = %s and code = any(%s) order by name",
        (tenant, [c for c, rule in scope.items() if subject and rule.get("subject") == subject]),
    ):
        kinds = scope[r["code"]].get("kinds") or []
        counted = conn.execute(
            "select count(*) filter (where kind = any(%s)) as statements,"
            " count(*) filter (where kind = any(%s) and level_code = any(%s)) as at_grade"
            " from framework_statement where tenant_id = %s and framework_code = %s",
            (kinds, kinds, levels, tenant, r["code"]),
        ).fetchone()
        frameworks.append({"code": r["code"], "name": r["name"], "levels": levels, **counted})
    strands = []
    if framework in [f["code"] for f in frameworks]:
        b = {"source_kind": "framework", "source_ref": framework, "grade": grade, "subject_code": subject}
        p = _params(conn, tenant, b)
        held = {s["code"] for s in statements(conn, tenant, b)} - {
            s["code"] for s in statements(conn, tenant, b, waiting=True)
        }
        by: dict[str, dict[str, Any]] = {}
        for s in conn.execute(_STATEMENTS + _ORDER, p).fetchall():
            row = by.setdefault(s["area"] or "", {"strand": s["area"] or "", "codes": [], "statements": 0, "lo": set()})
            head = s["code"].split(".", 1)[0]
            if head not in row["codes"]:
                row["codes"].append(head)
            row["statements"] += 1
            if s["code"] in held:
                row["lo"].update(_holders(conn, tenant, b, s["code"]))
        strands = [{**{k: v for k, v in r.items() if k != "lo"}, "objectives": len(r["lo"])} for r in by.values()]
    own = conn.execute(
        "select (select count(*) from learning_objective where tenant_id = %(t)s and subject_code = %(s)s"
        " and band = %(g)s and not retired) as objectives, (select count(*) from curriculum_unit where tenant_id = %(t)s"
        " and subject_code = %(s)s and grade = %(g)s and status <> 'retired') as units",
        {"t": tenant, "s": subject, "g": grade},
    ).fetchone()
    return {"subjects": subjects, "grades": grades, "frameworks": frameworks, "strands": strands, "own": dict(own)}


def _holders(conn: db.Conn, tenant: db.Id, b: dict[str, Any], code: str) -> set[str]:
    """The live objectives of the subject and grade that hold statement `code`: made from it or linked to it."""
    return {
        r["code"]
        for r in conn.execute(
            "select l.code from learning_objective l where l.tenant_id = %(t)s and l.band = %(grade)s"
            " and l.subject_code = %(subject)s and not l.retired and (l.source_text = %(fw)s || ' ' || %(c)s"
            " or exists (select 1 from objective_statement o where o.tenant_id = l.tenant_id and o.lo_code = l.code"
            " and o.framework_code = %(fw)s and o.statement_code = %(c)s and o.relation = any(%(relations)s::text[])))",
            {**_params(conn, tenant, b), "c": code},
        )
    }
