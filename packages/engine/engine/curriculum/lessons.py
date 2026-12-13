"""`engine curriculum lessons`: one lesson for each objective of a grade that has a unit and none yet (ADR 0195 steps 6 and 9).

The run, for one grade of config `curriculum.scope` (the scope rule of `link_questions`):

1. objectives  the grade's in-scope objectives (`learning_objective` of the scope's subject, `band` the grade, not retired)
               with a `unit_code` and no `lesson` row whose status is not `retired`, ordered by unit then `unit_ord`. One
               with no `unit_code` waits (`Report.waiting`): its unit is not built yet, so it is never asked.
2. facts       the skill's input (contract.json), every part from the database: the objective and the source's unit heading;
               its Cambridge statements (`objective_statement` + `framework_statement`, the relation as `match`); the two
               objectives before and after it by code in the same grade and subject; its kinds of question
               (`question_objective` rows not retired or sent back: the kind's `words` and two examples as `link_questions`
               makes them); the named mistakes of those kinds (`misconception`) with `wrong_answers` = confirmed wrong
               answers carrying the mistake's code on items of those kinds (`evidence_event` over `item_result`, a
               superseded reading not counted); the engage kinds (the skill's lists.json); the materials catalogue; no book
               pages (none read yet); the lesson's minutes from thresholds `curriculum.lessons.minutes_min` and `_max`.
3. make        `machines.write` (the skill's code rules, then its checker, one retry). Ok → one `lesson` row, status
               `checked`, `made_by` "skill.lesson v<version>", `checked_by` "skill.lesson.validate v<version>", `as_made` the
               whole output. Refused → no lesson; the faults go to config `curriculum.gap.lesson.<lo_code>` and the report.
               Never `signed` or `live` (gates G2 and the countersign do that).

Money (ADR 0124 stops): as `link_questions`: an objective costs 1 maker + 1 checker call, its worst case every checker
round (`rounds`) and code-only try, at `spend.price`. Before each objective the run adds its worst case to what it has spent and stops if that would
pass `max_rupees` (threshold `curriculum.lessons.max_rupees`, or --max-rupees); that objective and every one after are `left`.
"""

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from engine.core import db, settings, skill_spec
from engine.curriculum import link_questions as lq
from engine.skills import machines, spend
from engine.w2_print.focus_paper import question_text

SKILL = "lesson"
GAP_KEY = "curriculum.gap.lesson.{lo}"
MAX_RUPEES_KEY = "curriculum.lessons.max_rupees"
MINUTES_MIN_KEY = "curriculum.lessons.minutes_min"
MINUTES_MAX_KEY = "curriculum.lessons.minutes_max"
NEIGHBOURS = 2
MISTAKES = 5

NotInScope = lq.NotInScope


@dataclass
class Target:
    code: str
    unit_code: str
    ord: int
    inputs: dict[str, Any]  # the skill's input, as contract.json says


@dataclass
class Estimate:
    lessons: int  # objectives to make this run
    waiting: int  # objectives with no unit yet
    calls: int  # one try each: a maker and a checker
    rupees: float
    worst_rupees: float  # every checker round and code-only try used


@dataclass
class Report:
    lessons: int = 0  # objectives the run had to make
    waiting: int = 0
    checked: int = 0
    refused: int = 0
    left: int = 0  # not reached: the ceiling stopped the run
    calls: int = 0
    rupees: float = 0.0
    stopped: str = ""
    faults: list[str] = field(default_factory=list)  # "<lo code>: <faults>" for each refused


def skill() -> dict[str, Any]:
    return skill_spec.read(settings.SEED / "skills" / SKILL)


_OBJECTIVES = """
select o.code, o.title, o.unit, o.unit_code, o.unit_ord from learning_objective o
where o.tenant_id = %(t)s and o.band = %(grade)s and o.subject_code = %(subject)s and not o.retired
  and (%(only)s::text is null or o.code = %(only)s) and (%(made_too)s or not exists (select 1 from lesson l where l.tenant_id = o.tenant_id and l.lo_code = o.code and l.status <> 'retired'))
order by o.unit_code nulls last, o.unit_ord, o.code"""

_NEIGHBOURS = """
select code, title as text from learning_objective where tenant_id = %(t)s and band = %(grade)s
  and subject_code = %(subject)s and not retired and code {cmp} %(lo)s order by code {order} limit %(n)s"""

_CAMBRIDGE = """
select s.code, coalesce(s.text, '') as words, os.relation as match from objective_statement os
join framework_statement s on s.tenant_id = os.tenant_id and s.framework_code = os.framework_code and s.code = os.statement_code
where os.tenant_id = %(t)s and os.lo_code = %(lo)s order by s.code"""

_CATALOGUE = "select name from material_item where tenant_id = %(t)s order by lower(name), code"


def _catalogue(held: list[str], kit: list[str]) -> list[str]:
    """The school's catalogue, then the standard Grade 1-4 maths kit (the lesson skill's lists.json) not already in it by
    name in any case: a time or measure lesson is never taught without a clock or a ruler. A kit item the school lacks
    shows on the lesson's materials, where the materials list orders it."""
    have = {h.lower() for h in held}
    return held + [k for k in kit if k.lower() not in have]


_KINDS = """
select skill_set_code as s, template as m from question_objective
where tenant_id = %(t)s and lo_code = %(lo)s and status not in ('retired', 'sent_back') order by 1, 2"""

# the named mistakes of the kinds' items: those children made (confirmed wrong answers), else those of the items' operation
_MISTAKES = """
with its as (select i.id, i.spec ->> 'op' as op from item i, unnest(%(s)s::text[], %(m)s::text[]) as k(s, m)
             where i.tenant_id = %(t)s and i.skill_set_code = k.s and i.template = k.m),
made as (select c as code, count(*) as n from evidence_event e
         join item_result r on r.id = e.item_result_id and r.item_id in (select id from its)
         join capture p on p.id = r.capture_id and p.superseded_by is null, unnest(e.misconception_codes) as c
         where e.tenant_id = %(t)s and e.correct is false and e.confirmed_by is not null group by 1)
select distinct on (m.code) m.code, m.name, m.description, m.repair_hint, coalesce(made.n, 0)::int as wrong_answers
from misconception m left join made on made.code = m.code
where m.tenant_id = %(t)s and (made.n > 0 or m.op = 'any' or m.op in (select op from its))
order by m.code"""


def _facts(
    conn: db.Conn, t: db.Id, grade: str, subject: dict[str, Any], o: dict[str, Any], sk: dict[str, Any]
) -> dict[str, Any]:
    p = {"t": t, "grade": grade, "subject": subject["code"], "lo": o["code"], "n": NEIGHBOURS}
    kinds = conn.execute(_KINDS, p).fetchall()
    shown = []
    for k in kinds:
        q = {**p, "s": k["s"], "m": k["m"]}
        shown.append(
            {
                "template": k["m"],
                "words": db.one(conn, lq._WORDS, q)["words"],
                "examples": [question_text(x) for x in conn.execute(lq._EXAMPLES, q).fetchall()],
            }
        )
    mistakes = conn.execute(
        _MISTAKES, {**p, "s": [k["s"] for k in kinds], "m": [k["m"] for k in kinds]}
    ).fetchall()
    mistakes.sort(key=lambda r: (-r["wrong_answers"], r["code"]))
    before = conn.execute(_NEIGHBOURS.format(cmp="<", order="desc"), p).fetchall()
    return {
        "grade": grade,
        "subject": subject["name"],
        "objective": {"code": o["code"], "text": o["title"], "unit": o["unit"]},
        "cambridge": [dict(r) for r in conn.execute(_CAMBRIDGE, p).fetchall()],
        "before": [dict(r) for r in reversed(before)],
        "after": [dict(r) for r in conn.execute(_NEIGHBOURS.format(cmp=">", order="asc"), p).fetchall()],
        "question_kinds": shown,
        "misconceptions": [dict(r) for r in mistakes[:MISTAKES]],
        "engage_kinds": sk["lists"]["engage_kinds"],
        "catalogue": _catalogue(
            [r["name"] for r in conn.execute(_CATALOGUE, p).fetchall()], sk["lists"]["maths_kit"]
        ),
        "book_pages": [],
        "minutes_min": int(settings.required(conn, MINUTES_MIN_KEY)),
        "minutes_max": int(settings.required(conn, MINUTES_MAX_KEY)),
    }


def plan(conn: db.Conn, t: db.Id, grade: str, sk: dict[str, Any] | None = None, lo: str | None = None,
         limit: int | None = None, made_too: bool = False) -> tuple[list[Target], int]:  # fmt: skip
    """(the lessons to make with their inputs, at most `limit` and only `lo` when named; how many objectives wait for
    a unit). `made_too`: objectives with a lesson as well (a dry run of a sheet draft, #1395). Raises NotInScope first."""
    sk = sk or skill()
    code = lq.subject_of(conn, t, grade)
    subject = db.one(conn, "select code, name from subject where tenant_id = %s and code = %s", (t, code))
    todo: list[Target] = []
    waiting = 0
    for o in conn.execute(
        _OBJECTIVES, {"t": t, "grade": grade, "subject": code, "only": lo, "made_too": made_too}
    ).fetchall():
        if o["unit_code"] is None:
            waiting += 1
        elif limit is None or len(todo) < limit:
            todo.append(
                Target(o["code"], o["unit_code"], o["unit_ord"], _facts(conn, t, grade, subject, o, sk))
            )
    return todo, waiting


def _worst(conn: db.Conn, sk: dict[str, Any]) -> tuple[float, float]:
    one = spend.price(conn, sk, False) + spend.price(conn, sk, True)
    rounds = machines.rounds(sk)  # every checker round a maker and a checker call, plus the code-only tries
    return one, rounds * one + int(sk.get("code_retries", 0)) * spend.price(conn, sk, False)


def estimate(conn: db.Conn, t: db.Id, grade: str, sk: dict[str, Any] | None = None, lo: str | None = None,
             limit: int | None = None) -> Estimate:  # fmt: skip
    """What a run would ask and cost, by code: no call, no row written."""
    sk = sk or skill()
    todo, waiting = plan(conn, t, grade, sk, lo, limit)
    one, worst = _worst(conn, sk)
    return Estimate(len(todo), waiting, 2 * len(todo), one * len(todo), worst * len(todo))


def make(conn: db.Conn, t: db.Id, grade: str, ask: machines.Ask, max_rupees: float | None = None,
         sk: dict[str, Any] | None = None, lo: str | None = None, limit: int | None = None,
         done: Callable[[], None] | None = None) -> Report:  # fmt: skip
    """The run: a lesson, checked, or a gap row, for each objective of `grade` not yet done (at most `limit`). `done`
    runs after each objective (the command commits there), so a run that stops part-way keeps what it made and paid
    for, and a rerun starts where it stopped."""
    sk = sk or skill()
    if max_rupees is None:
        max_rupees = settings.required(conn, MAX_RUPEES_KEY)
    todo, waiting = plan(conn, t, grade, sk, lo, limit)
    rep = Report(lessons=len(todo), waiting=waiting)
    _, worst = _worst(conn, sk)
    status = (
        "draft" if drafting(conn, sk, t) else "checked"
    )  # ADR 0202: an unscored prompt's lessons are never signable

    def counted(purpose: str, variables: dict[str, Any], about: str) -> dict[str, Any]:
        rep.calls += 1
        rep.rupees += spend.price(conn, sk, purpose.endswith(".validate"))
        return ask(purpose, variables, about)

    for i, target in enumerate(todo):
        if rep.rupees + worst > max_rupees:
            rep.left = len(todo) - i
            rep.stopped = f"the next lesson could pass the ceiling of {max_rupees:g} rupees"
            break
        out = machines.write(sk, target.inputs, counted, about=target.code)
        if out.status == "ok" and out.output:
            _write_lesson(conn, t, sk, target, out.output, status)
            rep.checked += 1
        else:
            why = "; ".join(out.faults)
            settings.put(conn, GAP_KEY.format(lo=target.code), why, tenant=t,
                         description=f"No lesson could be made for {target.code}")  # fmt: skip
            rep.refused += 1
            rep.faults.append(f"{target.code}: {why}")
        if done:
            done()
    return rep


def _write_lesson(conn: db.Conn, t: db.Id, sk: dict[str, Any], target: Target, out: dict[str, Any],
                  status: str = "checked") -> None:  # fmt: skip
    connect = {k: v for k, v in out["connect"].items() if k != "book_page" or v}
    m = out["misconception"]
    version = sk["version"]
    conn.execute(
        "insert into lesson (tenant_id, code, unit_code, lo_code, ord, title, outcome, prior_knowledge, keywords,"
        " engage_kind, engage, understand, connect, misconception, response, materials, minutes, as_made, status,"
        " made_by, checked_by) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,"
        " %s, %s, %s)",
        (
            t, f"{target.code}.L1", target.unit_code, target.code, target.ord, out["title"], out["outcome"],
            ", ".join(out["prior"]), out["keywords"], out["engage_kind"], json.dumps(out["engage"]),
            json.dumps(out["understand"]), json.dumps(connect), f"{m['code']}: {m['says']}", m["response"],
            out["materials"], out["minutes"], json.dumps(out), status,
            f"{skill_spec.purpose(SKILL)} v{version}", f"{skill_spec.purpose(SKILL, True)} v{version}",
        ),
    )  # fmt: skip


FLAG_KEY = "curriculum.lesson.single_signer_until_educators"
DRAFTS_KEY = "curriculum.lessons.unscored_drafts"


def drafting(conn: db.Conn, sk: dict[str, Any], t: db.Id | None = None) -> bool:
    """ADR 0202: the prompt has not passed its score (SKILL.md not active) and the flag lets it write drafts anyway."""
    return not sk.get("active") and settings.config(conn, DRAFTS_KEY, tenant=t) is True


_SIGN = """
update lesson l set status = 'live', signed_by = %(who)s, signed_at = now(), pre_educator = true, updated_at = now()
from learning_objective o
where l.tenant_id = %(t)s and o.tenant_id = l.tenant_id and o.code = l.lo_code and o.band = %(grade)s
  and o.subject_code = %(subject)s and l.status = any(%(states)s) and l.checked_by is not null
  and (%(code)s::text is null or l.code = %(code)s)"""


class NotAllowed(ValueError):
    """The exception is off, or the one signing is not the subject's named signer: nothing is written."""


def single_signer(conn: db.Conn, t: db.Id) -> bool:
    """ADR 0200: while config FLAG_KEY is true, the subject's named signer alone makes a lesson live."""
    return settings.config(conn, FLAG_KEY, tenant=t) is True


def signer_of(conn: db.Conn, t: db.Id, subject: str) -> str | None:
    """The subject's named signer (config `curriculum.signer.<SUBJECT>`, ADR 0195 item 7), as text; None with none."""
    who = settings.config(conn, f"curriculum.signer.{subject}", tenant=t)
    return str(who) if who else None


def sign_pre_educator(conn: db.Conn, t: db.Id, grade: str, who: Any, code: str | None = None,
                      subject: str | None = None, read_drafts: bool = False) -> int:  # fmt: skip
    """ADR 0195 amendment (Nimish, 9 Dec 2026): while config FLAG_KEY is true, the subject's named signer alone makes every
    `checked` lesson of `grade` (or only lesson `code`, the Studio's one-at-a-time door) live, each marked `pre_educator`
    (so it goes to its educator once the flag is off). Rows code or the checker refused never reached `checked`, so they
    stay out. `subject` is the scope's unless named (a Studio build names its own). `read_drafts` (ADR 0202 amendment,
    Nimish 10 Dec 2026): the signer has read the grade's unsigned drafts whole and passed them, so his read stands in
    for the score the prompt lacks and the drafts go live too. Returns how many went live; the caller commits."""
    subject = subject or lq.subject_of(conn, t, grade)
    if not single_signer(conn, t):
        raise NotAllowed(
            f"config {FLAG_KEY} is not on: a lesson goes live only with an educator's signature and a countersign"
        )
    if signer_of(conn, t, subject) != str(who):
        raise NotAllowed("only the subject's named signer may make lessons live under the exception")
    states = ["checked", "draft"] if read_drafts else ["checked"]
    p = {"t": t, "grade": grade, "subject": subject, "who": who, "code": code, "states": states}
    return conn.execute(_SIGN, p).rowcount


_EDUCATOR_SIGNS = """
update lesson set status = 'signed', signed_by = %(who)s, signed_at = now(), updated_at = now()
where tenant_id = %(t)s and code = %(code)s and status = 'checked' and checked_by is not null"""

_COUNTERSIGN = """
update lesson set status = 'live', countersigned_by = %(who)s, countersigned_at = now(), updated_at = now()
where tenant_id = %(t)s and code = %(code)s and status = 'signed' and signed_by is distinct from %(who)s"""


_EDUCATOR_OF = """
select exists (
  select 1 from staff_role_grant g join school_class c on c.id = g.school_class_id and c.tenant_id = g.tenant_id
  join lesson l on l.tenant_id = g.tenant_id and l.code = %(code)s
  join curriculum_unit u on u.tenant_id = l.tenant_id and u.code = l.unit_code and u.grade = c.grade_code
  where g.tenant_id = %(t)s and g.staff_id = %(who)s and g.valid_from <= %(today)s
    and (g.valid_to is null or g.valid_to > %(today)s)) as ok"""


def educator_of(conn: db.Conn, t: db.Id, code: str, who: Any) -> bool:
    """`who` holds a class today of the grade lesson `code` is for (a role grant with a class, `staff_role_grant`)."""
    today = settings.school_today(conn, t)
    return bool(db.one(conn, _EDUCATOR_OF, {"t": t, "code": code, "who": who, "today": today})["ok"])


class NotWaiting(ValueError):
    """The lesson is not (or no longer) waiting for that signature: nothing was written."""


def sign_g2(conn: db.Conn, t: db.Id, subject: str, code: str, who: Any) -> str:
    """ADR 0195 gate G2 for one lesson, with config FLAG_KEY off: an educator of a class of its grade (`educator_of`) who
    is not the subject's named signer signs a `checked` lesson (`signed`), then the named signer countersigns it (`live`). The lesson's row is locked while it is
    read and signed, and each update is guarded by the status it was read in. Returns what was done ("signed",
    "countersigned"); refused (NotAllowed) with the flag on or for the wrong person at either step, and (NotWaiting) when
    the signature would write nothing."""
    if single_signer(conn, t):
        raise NotAllowed(f"config {FLAG_KEY} is on: the subject's named signer alone signs (ADR 0200)")
    found = conn.execute(
        "select status, signed_by from lesson where tenant_id = %s and code = %s for update", (t, code)
    ).fetchone()
    if found is None:
        raise NotWaiting(f"there is no lesson {code}")
    named = signer_of(conn, t, subject) == str(who)
    if found["status"] == "checked":
        if named:
            raise NotAllowed("an educator signs first; the subject's named signer countersigns")
        if not educator_of(conn, t, code, who):
            raise NotAllowed("only an educator of a class of this lesson's grade signs it first")
        if conn.execute(_EDUCATOR_SIGNS, {"t": t, "code": code, "who": who}).rowcount != 1:
            raise NotWaiting(f"lesson {code} was not signed: it has no checker's pass")
        return "signed"
    if not named:
        raise NotAllowed("only the subject's named signer countersigns a lesson")
    if found["status"] == "signed" and str(found["signed_by"]) == str(who):
        raise NotAllowed("the one who signed a lesson does not countersign it")
    if conn.execute(_COUNTERSIGN, {"t": t, "code": code, "who": who}).rowcount != 1:
        raise NotWaiting(f"lesson {code} was not countersigned: it is {found['status']}, not waiting for it")
    return "countersigned"


_SAMPLE = """
select l.code, l.lo_code, o.title as objective, l.title, l.outcome, l.engage_kind, l.engage, l.understand, l.connect,
       l.misconception, l.response, l.materials, l.minutes, l.keywords
from lesson l join learning_objective o on o.tenant_id = l.tenant_id and o.code = l.lo_code
where l.tenant_id = %(t)s and o.band = %(grade)s and l.status in ('checked', 'draft')
order by md5(l.code || %(seed)s) limit %(n)s"""


def sample(conn: db.Conn, t: db.Id, grade: str, n: int, seed: str = "blind") -> str:
    """B1's blind read: `n` of the grade's checked (unsigned) lessons, picked by a hash of their codes, not by any score,
    as Markdown an educator can read straight through. Read-only."""
    rows = conn.execute(_SAMPLE, {"t": t, "grade": grade, "n": n, "seed": seed}).fetchall()
    out = [f"# {grade} lessons: blind sample of {len(rows)}", ""]
    for i, r in enumerate(rows, 1):
        out += [f"## {i}. {r['title']}", f"Objective {r['lo_code']}: {r['objective']}", "",
                f"**Outcome.** {r['outcome']} ({r['minutes']} min; keywords: {', '.join(r['keywords'])})", ""]  # fmt: skip
        for part in ("engage", "understand", "connect"):
            p = r[part]
            label = f"{part.capitalize()} ({p['minutes']} min" + (
                f", {r['engage_kind']})" if part == "engage" else ")"
            )
            out += [f"**{label}**"] + [f"{k}. {s}" for k, s in enumerate(p["steps"], 1)] + [""]
        out += [f"**Mistake it guards against.** {r['misconception']}", f"**If seen.** {r['response']}",
                f"**Materials.** {', '.join(r['materials'])}", "", "Pass / Fail: ____  Why: ____", ""]  # fmt: skip
    return "\n".join(out)
