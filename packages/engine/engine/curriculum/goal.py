"""`engine curriculum goal <name>`: each sentence of slice `curriculum-maths` (scoreboard.json, ADR 0195), read from a database.

`loop scoreboard` runs these with `--live`: a line is LIVE only when its check reads the live database and passes. Each prints
one line, `PASS <name>: <counts>` or `FAIL <name>: <counts>`, never a child's or a person's name. A check fails on an empty
school: nothing to count is never done. A line that needs a person (a sample, a signer, an educator's view) or a step not built
yet fails and says what is missing; it never passes by default."""

import json
from collections.abc import Callable
from typing import LiteralString

from engine.core import db, settings, stmt_scope
from engine.core.live import LIVE_ENV, url  # the one rule for --live (a local copy never passes for live)
from engine.core.stmt_scope import scoped_levels

__all__ = ["CHECKS", "LIVE_ENV", "NAMES", "run", "url"]

# The names are scoreboard.json's, in its order.
NAMES = (
    "a1-question-objective",
    "a2-lesson-arc",
    "a3-book-pages",
    "a4-answers-by-code",
    "a5-maker-checker-signer",
    "a6-prompt-scored",
    "a7-one-home",
    "a8-source-linked",
    "b1-blind-sample",
    "b2-checker-catches",
    "b3-same-twice",
    "b4-lessons-signed-lightly",
    "c1-gate-wait",
    "c2-gate-speed",
    "c3-lessons-taught",
    "c4-level-order",
    "c5-cost-ceiling",
    "d1-answers-shown",
    "d2-state-rests-on",
    "d3-class-page",
    "d4-educator-agrees",
    "d5-questions-per-level",
)

# The school, its maths questions (subject and grades from its `curriculum.scope` setting, passed in as parameters; none = nothing counted) (any status; `active` is added where it matters) and objectives not retired.
_WITH = """
with t as (select id from tenant where slug = %(slug)s),
qs as (
  select i.id, i.status, i.difficulty from item i
  where i.tenant_id = (select id from t) and exists (
    select 1 from skill s join topic tp on tp.tenant_id = s.tenant_id and tp.code = s.topic_code
    where s.tenant_id = i.tenant_id and s.rung_code = i.rung_code and s.grade = any(%(grades)s::text[])
      and tp.subject_code = %(subject)s::text)),
los as (
  select o.* from learning_objective o
  where o.tenant_id = (select id from t) and o.band = any(%(grades)s::text[])
    and o.subject_code = %(subject)s::text and not o.retired),
answers as (
  select distinct on (e.item_result_id) r.item_id from evidence_placed e join item_result r on r.id = e.item_result_id
  where e.tenant_id = (select id from t) and e.confirmed_by is not null and r.item_id in (select id from qs))
"""


def _row(conn: db.Conn, select: LiteralString, **extra: object) -> dict:
    """The one row of `select` run after `_WITH`; the settings it counts by are read here, through the one reader."""
    scope = settings.config(conn, "curriculum.scope") or {}
    subject, grades = scope.get("subject"), scope.get("grades") or []
    return db.one(
        conn, _WITH + select, {"slug": db.tenant_slug(), "subject": subject, "grades": grades, **extra}
    )


def _codes(conn: db.Conn, prefix: str) -> list[str]:
    """The codes after `prefix` of every setting that starts with it (`curriculum.gap.` → the objectives on the gap list)."""
    return [k.removeprefix(prefix) for k in settings.every(conn, prefix)]


_reasons = stmt_scope.reasons  # the one reading of a reason (a blank value is no reason)


def run(conn: db.Conn, name: str) -> tuple[bool, str]:
    """→ (passed, the line to print) for the check called `name`; an unknown name raises KeyError."""
    ok, counts = CHECKS[name](conn)
    return ok, f"{'PASS' if ok else 'FAIL'} {name}: {counts}"


def a1_question_objective(conn: db.Conn) -> tuple[bool, str]:
    """Every active Grades 1–4 maths question leads, through a live `question_objective`, to one objective that has a
    competency (an `objective_statement`) or says "none" with a reason, and a source (`source_text` or a statement).
    Counts: questions, with an objective, of those with a competency or a reason, with a source. Fails on 0 questions."""
    r = _row(
        conn,
        """, q as (
  select o.code, o.source_text,
    exists (select 1 from objective_statement st where st.tenant_id = o.tenant_id and st.lo_code = o.code) as stmt,
    o.code = any(%(no_competency)s::text[]) as why
  from qs left join item_objective io on io.item_id = qs.id
  left join los o on o.tenant_id = io.tenant_id and o.code = io.lo_code
  where qs.status = 'active')
select count(*) as n, count(code) as linked, count(*) filter (where stmt or why) as comp,
  count(*) filter (where (stmt or why) and (stmt or btrim(coalesce(source_text, '')) <> '')) as src from q""",
        no_competency=_codes(conn, "curriculum.no_competency."),
    )
    ok = r["n"] > 0 and r["n"] == r["linked"] == r["comp"] == r["src"]
    return (
        ok,
        f"{r['n']} questions, {r['linked']} with an objective, {r['comp']} of those with a competency or a reason, {r['src']} with a source",
    )


def a2_lesson_arc(conn: db.Conn) -> tuple[bool, str]:
    """Every live lesson has Engage, Understand and Connect each with a step, and Engage names a kind and no book page.
    The database already refuses the rest (ADR 0195 item 6); this counts live lessons and any that slipped past. Fails on
    0 live lessons: no lesson is not done."""
    r = _row(
        conn,
        """select count(*) as n, count(*) filter (where not (
  engage_kind is not null and jsonb_array_length(engage -> 'steps') >= 1 and jsonb_array_length(understand -> 'steps') >= 1
  and jsonb_array_length(connect -> 'steps') >= 1 and not engage ? 'book_page')) as bad
from lesson where tenant_id = (select id from t) and status = 'live'""",
    )
    return r["n"] > 0 and r[
        "bad"
    ] == 0, f"{r['n']} live lessons, {r['bad']} outside Engage, Understand, Connect"


def a5_maker_checker_signer(conn: db.Conn) -> tuple[bool, str]:
    """Every live or signed `curriculum_unit`, `lesson` and `question_objective` row has a maker, a checker that is not
    the maker and the school's named signer (`config` `curriculum.signer.<subject>`). A signed lesson (an educator signed at G2) needs
    only a signature; a live lesson is countersigned by the named signer, or signed by the named signer alone and marked pre_educator
    (ADR 0195 amendment, 9 Dec 2026). Counts only the scope's subject and grades
    (`curriculum.scope`), retired objectives included. No signer named = FAIL. Fails on 0 such rows."""
    subject = (settings.config(conn, "curriculum.scope") or {}).get("subject")
    signer = settings.config(conn, f"curriculum.signer.{subject}") if subject else None
    r = _row(
        conn,
        """, x as (
  select status, made_by, checked_by, signed_by::text as signed, signed_by::text as final from curriculum_unit u
    where tenant_id = (select id from t) and u.subject_code = %(subject)s::text and u.grade = any(%(grades)s::text[])
  union all select status, made_by, checked_by, signed_by::text, signed_by::text from question_objective
    where tenant_id = (select id from t) and lo_code in (select o.code from learning_objective o where o.tenant_id = (select id from t)
      and o.band = any(%(grades)s::text[]) and o.subject_code = %(subject)s::text)
  union all select status, made_by, checked_by, signed_by::text, case when status = 'live' then coalesce(countersigned_by, case when pre_educator then signed_by end)::text
    else %(signer)s::text end from lesson where tenant_id = (select id from t) and lo_code in (select o.code from learning_objective o where o.tenant_id = (select id from t)
      and o.band = any(%(grades)s::text[]) and o.subject_code = %(subject)s::text))
select count(*) as n, count(*) filter (where checked_by is null or checked_by = made_by or signed is null
  or final is distinct from %(signer)s::text) as bad from x where status in ('live', 'signed')""",
        signer=signer,
    )
    line = f"{r['n']} live or signed rows, {r['bad']} without a maker, a different checker and a signer"
    if signer is None:
        return False, f"{line}; no signer named (config curriculum.signer.<subject>)"
    return r["n"] > 0 and r["bad"] == 0, line


def a7_one_home(conn: db.Conn) -> tuple[bool, str]:
    """Among Grades 1–4 maths objectives not retired: none under two or more skills, none in no unit, no two with the same
    title in one grade; and every confirmed maths answer (`evidence_event` with `confirmed_by`, from an `item_result`) still
    reaches an active question. Counts each."""
    r = _row(
        conn,
        """select (select count(*) from los) as n,
  (select count(*) from los where (select count(*) from learning_objective_skill k
     where k.tenant_id = los.tenant_id and k.lo_code = los.code) >= 2) as multi,
  (select count(*) from los where unit_code is null) as no_unit,
  (select count(*) from (select 1 from los group by band, lower(btrim(title)) having count(*) > 1) d) as dup,
  (select count(*) from answers where item_id not in (select id from qs where status = 'active')) as lost""",
    )
    ok = r["n"] > 0 and r["multi"] == r["no_unit"] == r["dup"] == r["lost"] == 0
    return ok, (
        f"{r['n']} objectives, {r['multi']} under two or more skills, {r['no_unit']} in no unit, "
        f"{r['dup']} repeated titles, {r['lost']} confirmed answers no longer reaching an active question"
    )


def d1_answers_shown(conn: db.Conn) -> tuple[bool, str]:
    """Every confirmed maths answer (`evidence_event` → `item_result` → `item`) reaches an objective and a level through
    `item_objective`. Counts: confirmed answers, reaching an objective. Fails on 0 confirmed answers."""
    r = _row(
        conn,
        """select count(*) as n, count(*) filter (where exists (
  select 1 from item_objective io where io.item_id = answers.item_id and io.difficulty is not null)) as shown from answers""",
    )
    return r["n"] > 0 and r["n"] == r[
        "shown"
    ], f"{r['n']} confirmed answers, {r['shown']} reaching an objective and a level"


def d5_questions_per_level(conn: db.Conn) -> tuple[bool, str]:
    """Every Grades 1–4 maths objective not retired has at least `curriculum.questions_per_level` (config) active questions
    (through `item_objective`) at each level of the `difficulty` table, or a gap-list row (`config` `curriculum.gap.<lo code>` with a reason). Counts:
    objectives, full, on the gap list, neither."""
    per_level = settings.config(conn, "curriculum.questions_per_level")
    r = _row(
        conn,
        """, at_level as materialized (
  select io.lo_code, io.difficulty, count(*) as n from item_objective io join qs on qs.id = io.item_id and qs.status = 'active'
  where io.tenant_id = (select id from t) group by io.lo_code, io.difficulty),
per as (
  select o.code, (select count(*) from difficulty d where d.tenant_id = o.tenant_id) > 0
    and not exists (select 1 from difficulty d where d.tenant_id = o.tenant_id and coalesce((
      select x.n from at_level x where x.lo_code = o.code and x.difficulty = d.code), 0)
      < %(per_level)s::int)
    and %(per_level)s::int is not null as whole,
    o.code = any(%(gap)s::text[]) as gap
  from los o)
select count(*) as n, count(*) filter (where whole) as whole, count(*) filter (where gap and not whole) as gap,
  count(*) filter (where not gap and not whole) as neither from per""",
        per_level=per_level,
        gap=_codes(conn, "curriculum.gap."),
    )
    return r["n"] > 0 and r["neither"] == 0, (
        f"{r['n']} objectives, {r['whole']} with {per_level} or more questions at every level, "
        f"{r['gap']} on the gap list, {r['neither']} neither"
    )


def a8_source_linked(conn: db.Conn) -> tuple[bool, str]:
    """#1320, #1341 (ADR 0195 goal 22): every in-scope objective holds a statement of its subject's framework
    (`stmt.scope`) at one of its grade's levels (`stmt.band_level`, a list) as meets, partly_meets or extends, or has a
    `curriculum.no_statement.<lo>` reason; every statement of a `stmt.scope` level some in-scope grade maps to (`scoped_levels`) is held by an in-scope
    objective whose grade maps to that level, or has a `curriculum.gap.statement.<code>` reason. Counts only."""
    scope = settings.config(conn, "stmt.scope") or {}
    subject = (settings.config(conn, "curriculum.scope") or {}).get("subject")
    levels = settings.config(conn, "stmt.band_level") or {}
    frameworks = [fw for fw, rule in scope.items() if rule.get("subject") == subject]
    in_band = "(%(levels)s::jsonb -> o.band) @> to_jsonb(sts.level_code)"
    r = _row(
        conn,
        f""", held as (
  select h.lo_code, h.framework_code, h.statement_code from objective_statement h
  where h.tenant_id = (select id from t) and h.relation in ('meets', 'partly_meets', 'extends')),
sts as (
  select distinct s.framework_code, s.code, s.level_code
  from framework_statement s, jsonb_each(%(levels)s::jsonb) l,
    jsonb_array_elements_text(case when jsonb_typeof(l.value) = 'array' then l.value else '[]'::jsonb end) v
  where s.tenant_id = (select id from t) and s.framework_code = any(%(fws)s::text[]) and s.level_code = v
    and (%(fwscope)s::jsonb -> s.framework_code -> 'kinds') @> to_jsonb(s.kind)
    and (%(fwscope)s::jsonb -> s.framework_code -> 'levels') @> to_jsonb(s.level_code)
    and l.key = any(%(grades)s::text[])),
links as (
  select h.lo_code, sts.framework_code, sts.code as statement_code, sts.level_code
  from held h join sts on sts.framework_code = h.framework_code and sts.code = h.statement_code
  join los o on o.code = h.lo_code where {in_band})
select (select count(*) from los) as n,
  (select count(*) from los o where exists (select 1 from links k where k.lo_code = o.code)) as linked,
  (select count(*) from los o where o.code = any(%(no_lo)s::text[])
     and not exists (select 1 from links k where k.lo_code = o.code)) as reasoned,
  (select count(*) from sts) as m,
  (select count(*) from sts where exists (select 1 from links k
     where k.framework_code = sts.framework_code and k.statement_code = sts.code)) as held,
  (select count(*) from sts where sts.code = any(%(gap)s::text[]) and not exists (select 1 from links k
     where k.framework_code = sts.framework_code and k.statement_code = sts.code)) as gapped""",
        levels=json.dumps(levels),
        fws=frameworks,
        fwscope=json.dumps(
            {
                fw: {"kinds": scope[fw].get("kinds", []), "levels": scoped_levels(conn, scope[fw])}
                for fw in frameworks
            }
        ),
        no_lo=_reasons(conn, "curriculum.no_statement."),
        gap=_reasons(conn, "curriculum.gap.statement."),
    )
    ok = (
        r["n"] > 0
        and r["m"] > 0
        and r["n"] == r["linked"] + r["reasoned"]
        and r["m"] == r["held"] + r["gapped"]
    )
    return ok, (
        f"{r['n']} objectives, {r['linked']} linked, {r['reasoned']} with a reason; "
        f"{r['m']} statements, {r['held']} held, {r['gapped']} on the gap list"
    )


def not_measured(what: str) -> Callable[[db.Conn], tuple[bool, str]]:
    """A line whose step or person is not in place yet: always FAIL, saying what is missing."""

    def check(conn: db.Conn) -> tuple[bool, str]:
        return False, f"not measured yet: {what}"

    return check


CHECKS: dict[str, Callable[[db.Conn], tuple[bool, str]]] = {
    "a1-question-objective": a1_question_objective,
    "a2-lesson-arc": a2_lesson_arc,
    "a3-book-pages": not_measured("book upload (step 1) is not built"),
    "a4-answers-by-code": not_measured("the answer audit is not built"),
    "a5-maker-checker-signer": a5_maker_checker_signer,
    "a6-prompt-scored": not_measured("prompt scores are not recorded in the database"),
    "a7-one-home": a7_one_home,
    "a8-source-linked": a8_source_linked,
    "b1-blind-sample": not_measured("no blind sample read by the signer"),
    "b2-checker-catches": not_measured("no planted-bad run recorded"),
    "b3-same-twice": not_measured("no repeat run recorded"),
    "b4-lessons-signed-lightly": not_measured("no lessons signed at G2"),
    "c1-gate-wait": not_measured("no signer named and no gate opened"),
    "c2-gate-speed": not_measured("no gate opened"),
    "c3-lessons-taught": not_measured("no published lessons"),
    "c4-level-order": not_measured("the level-order count is not built"),
    "c5-cost-ceiling": not_measured("no chapter run priced"),
    "d1-answers-shown": d1_answers_shown,
    "d2-state-rests-on": not_measured("the child page does not show what a state rests on"),
    "d3-class-page": not_measured("the class maths page is not built"),
    "d4-educator-agrees": not_measured("no educator's view recorded"),
    "d5-questions-per-level": d5_questions_per_level,
}
