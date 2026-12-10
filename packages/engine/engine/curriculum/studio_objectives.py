"""Step 3 of a Studio build, write objectives (#1397, ADR 0211): the build's framework statements no objective of its
subject and grade holds yet become the machine's lines, and the learning-objective skill writes each line of the subject
and grade not yet an objective, as `engine curriculum lo-write` does (`lo_write`). Priced by code before any call."""

from typing import Any, LiteralString

from engine.core import db, settings, skill_spec
from engine.skills import spend
from engine.w1_bank import apply_seed, lo_write
from engine.w1_bank.stmt_match import RELATIONS

# A line made from a statement: the statement's words, under its strand's last part as heading, `source_text` naming it.
SKILL = "learning-objective"

# The build's statements: the framework's, of the kinds its `stmt.scope` names, at the levels `stmt.band_level` gives the
# grade, in the strands chosen (every strand when none is), with words. Parameters: `params`'s.
FROM_STATEMENTS: LiteralString = (
    " from framework_statement s where s.tenant_id = %(t)s and s.framework_code = %(fw)s"
    " and s.kind = any(%(kinds)s::text[]) and s.level_code = any(%(levels)s::text[])"
    " and (cardinality(%(strands)s::text[]) = 0 or s.area = any(%(strands)s::text[]))"
    " and btrim(coalesce(s.text, '')) <> ''"
)
STATEMENTS: LiteralString = "select s.code, s.area, s.text" + FROM_STATEMENTS
ORDER: LiteralString = " order by s.ord nulls last, s.code"
# A live objective `l` of the subject and grade that holds statement `s`: made from it (`source_text`) or linked to it
HOLDS: LiteralString = (
    "l.tenant_id = s.tenant_id and l.band = %(grade)s and l.subject_code = %(subject)s and not l.retired"
    " and (l.source_text = s.framework_code || ' ' || s.code or exists (select 1 from objective_statement o"
    " where o.tenant_id = l.tenant_id and o.lo_code = l.code and o.framework_code = s.framework_code"
    " and o.statement_code = s.code and o.relation = any(%(relations)s::text[])))"
)
_HELD: LiteralString = " and not exists (select 1 from learning_objective l where " + HOLDS + ")"


def params(conn: db.Conn, tenant: db.Id, b: dict[str, Any]) -> dict[str, Any]:
    """The parameters of `STATEMENTS` and `HOLDS` for build `b`."""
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


def statements(
    conn: db.Conn, tenant: db.Id, b: dict[str, Any], waiting: bool = False
) -> list[dict[str, Any]]:
    """The build's statements (none for a build from the school's own objectives); `waiting`: only those no objective
    of the subject and grade holds yet."""
    if b["source_kind"] != "framework" or not b["source_ref"]:
        return []
    q: LiteralString = STATEMENTS + _HELD + ORDER if waiting else STATEMENTS + ORDER
    return [dict(r) for r in conn.execute(q, params(conn, tenant, b)).fetchall()]


def of_strands(conn: db.Conn, tenant: db.Id, b: dict[str, Any]) -> set[str]:
    """The objectives of the subject and grade that hold a statement of the build's strands (made from it or linked to
    it, `HOLDS`): what step 4 of a build with strands chosen lists (#1398)."""
    q: LiteralString = (
        "select l.code from learning_objective l where exists (select 1"
        + FROM_STATEMENTS
        + " and "
        + HOLDS
        + ")"
    )
    return {r["code"] for r in conn.execute(q, params(conn, tenant, b)).fetchall()}


def narrow(conn: db.Conn, tenant: db.Id, b: dict[str, Any], los: list[Any]) -> list[Any]:
    """Step 4's objectives: in a build with strands chosen, the grade's objectives of those strands only (`of_strands`);
    other grades and subjects stay as `stmt-match --band` lists them."""
    if not b.get("strands"):
        return los
    ours = of_strands(conn, tenant, b)
    return [o for o in los if o.code in ours or o.band != b["grade"] or o.subject != b["subject_code"]]


def too_many(why: str) -> str:
    """The refusal when step 4's list cannot be asked: for a list over the cap, how to make it smaller."""
    if "over the" not in why:
        return f"{why}."
    return (
        f"{why}. Step 4 asks each statement against all of them in one list. Start a build with fewer strands: it"
        " lists only the objectives of the strands chosen."
    )


def make_lines(conn: db.Conn, tenant: db.Id, b: dict[str, Any]) -> int:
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


def skill(subject: str | None = None) -> dict[str, Any]:
    """The skill, its code rules read for `subject` (a subject code: its own banned words, `rules.for_subject`)."""
    return {**skill_spec.read(settings.SEED / "skills" / SKILL), "subject": subject}


def jobs(conn: db.Conn, tenant: db.Id, b: dict[str, Any], sk: dict[str, Any]) -> list[lo_write.Job]:
    """The subject and grade's lines not yet objectives, as `lo_write` builds its jobs."""
    return [
        j
        for j in lo_write.jobs(conn, tenant, b["grade"], sk["lists"])
        if j["row"]["subject_code"] == b["subject_code"]
    ]


def price(conn: db.Conn, tenant: db.Id, b: dict[str, Any]) -> tuple[int, float, float]:
    """Step 3 by code, no call, nothing written: a line for each waiting statement and each line already waiting, each a
    writer and a checker call (`spend.price`), one in five retried (`lo_write.RETRY_SHARE`); the worst every one twice."""
    sk = skill()
    n = len(statements(conn, tenant, b, waiting=True)) + len(jobs(conn, tenant, b, sk))
    once = n * (spend.price(conn, sk, False) + spend.price(conn, sk, True))
    return n, once * (1 + lo_write.RETRY_SHARE), once * 2
