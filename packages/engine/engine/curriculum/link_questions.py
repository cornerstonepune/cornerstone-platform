"""`engine curriculum link-questions`: every kind of maths question in scope gets one objective (ADR 0195 items 3, 4, 8).

A KIND is one (skill set, template): its questions are all made by one rule, so one `question_objective` row says which
objective all of them count towards. The run, for one grade of config `curriculum.scope`:

1. kinds    distinct (`item.skill_set_code`, `item.template`) of the school's active items whose `rung_code` names a
            `skill` of that grade whose topic's `subject_code` is the scope's subject. Ordered by skill set, then template.
            A LEGACY question (made before skill sets: no skill set, template 'legacy') is of the kind (its rung's
            skill, 'legacy'), so the answers given on the old papers reach an objective too (9 Dec, migration 20270322090000).
2. skip     a kind holding a `question_objective` row whose status is not `retired` (draft, checked, signed, live, or
            `sent_back`, which waits for the signer at G1), or a gap-list row, is skipped: a run never repeats work.
3. shortlist by code: the kind's skills' registry links (`skill_registry_link.registry_skill`) → the objectives under
            those registry skills (`learning_objective_skill`), of the same grade (`learning_objective.band`), the
            scope's subject, not retired; each as {code, name: title, what: unit}, ordered by code, no repeats. Then every other
            such objective whose `unit` is a unit of those candidates (a registry link can be missing). Over config
            `curriculum.link_questions.max_shortlist`: registry candidates first, then by code; the fault "shortlist cut at N".
4. one      → the link is code's: `made_by` CODE_MAKER. The checker reads it (5). Refused → `sent_back` at once with the
            checker's reasons: code would make the same link again, so there is nothing to retry.
   several  → the CHOOSE machine (`machines.choose`, skill `question-objective`, no second reader inside it): `made_by`
            "skill.question-objective v<version>". The checker reads the pick (5). Refused (by code: off the list or
            empty; or by the checker) → ONE retry, the same inputs plus `failures` (each reason on a line "- …").
            Refused again → `sent_back` with the last pick on the list and the reasons; no pick on the list after both
            tries → the gap list with the reasons. Never a third try.
   none     → the gap list: config `curriculum.gap.kind.<skill set>.<template>` (`settings.put`, for the school), its
            value the reason as a string ("no objective of the grade under the skill's registry links"). No call.
5. checker  `machines.validate` (the skill's `.validate` prompt, its own model) given the kind's inputs WITHOUT
            `failures`, the output `{"choice": [code]}` only (never the maker's reason, confidence or assumption, ADR
            0129) and the shortlist as its listing. Pass → status `checked`, `checked_by` "skill.question-objective.validate
            v<version>", `reason` the maker's reason (a code link: "the only objective of the grade under the skill's
            registry links"). Every made link is read by the checker, code's too.
6. writes   only `question_objective` rows with status `checked` or `sent_back` (`signed_by`, `signed_at` null) and gap
            rows in `config`. Never `signed` or `live` (gate G1 does that), never `item`, `evidence_event` or anything
            else. The caller commits.

The skill's input (contract.json): grade, subject (the `subject.name` of the scope's subject), template, words (the
`question_type.words` whose code is the template, else that of the type whose code is the kind's most common `item.fmt`,
else the template itself), examples (two of the kind's active items with the lowest `item_key`, as
`focus_paper.question_text` prints them). `about` for every call is "<skill set>/<template>".

Money (ADR 0124 stops): `estimate` prices a run by code with no call: a code link 1 checker call, a kind with several
candidates 1 maker + 1 checker call, a gap none; the worst case adds the retry (2 maker + 2 checker) for each kind with
several. Prices are `spend.price` (the measured rupees a call where config `skill.measured_inr_per_call` has the model,
else a count of tokens). `link` counts what it has spent as `spend.price` of each call it made; before each kind it adds
that kind's WORST case, and if the sum would pass `max_rupees` the run stops there: the kind and every one after it are
left (`Report.left`) and `Report.stopped` says why. A gap kind costs nothing and is never the one that stops a run.
"""

from dataclasses import dataclass, field
from typing import Any

from engine.core import db, settings, skill_spec
from engine.skills import machines, spend
from engine.w2_print.focus_paper import question_text

SKILL = "question-objective"
CODE_MAKER = "code:shortlist"
GAP_KEY = "curriculum.gap.kind.{skill_set}.{template}"
MAX_RUPEES_KEY = (
    "curriculum.link_questions.max_rupees"  # seeded threshold: a run's ceiling unless --max-rupees says
)
MAX_SHORTLIST_KEY = (
    "curriculum.link_questions.max_shortlist"  # seeded threshold: the most objectives a kind is offered
)


class NotInScope(ValueError):
    """The grade is not one of config `curriculum.scope`'s grades, or the school has no scope: nothing is read or asked."""


@dataclass
class Kind:
    skill_set_code: str
    template: str
    inputs: dict[str, Any]  # the skill's input, as contract.json says (no `failures`)
    options: list[
        dict[str, str]
    ]  # the shortlist: {code, name, what}, registry candidates first, then by code
    cut: int = 0  # the cap, when the shortlist was cut to it; else 0


@dataclass
class Estimate:
    kinds: int  # kinds to link this run (skipped ones not counted)
    skipped: int  # kinds already holding a row not retired, or on the gap list
    by_code: int  # one candidate
    to_choose: int  # several candidates
    gaps: int  # none
    calls: int  # one try each: by_code + 2 * to_choose
    rupees: float  # those calls at spend.price
    worst_rupees: float  # with the one retry of every kind to choose


@dataclass
class Report:
    kinds: int = 0  # kinds the run had to link (skipped ones not counted)
    skipped: int = 0
    by_code: int = 0  # links made by code (checked or sent back)
    chosen: int = 0  # links made by the CHOOSE machine (checked or sent back)
    checked: int = 0
    sent_back: int = 0
    gaps: int = 0
    left: int = 0  # kinds not reached: the ceiling stopped the run
    calls: int = 0
    rupees: float = 0.0  # spend.price of the calls made
    stopped: str = ""  # why the run stopped early, else empty
    faults: list[str] = field(
        default_factory=list
    )  # "<skill set>/<template>: <reason>" for each sent back or gap


def skill() -> dict[str, Any]:
    """The skill `question-objective` read from its seed folder."""
    return skill_spec.read(settings.SEED / "skills" / SKILL)


def subject_of(conn: db.Conn, t: db.Id, grade: str) -> str:
    """The scope's subject code for `grade` (config `curriculum.scope`, read with `settings.config(..., tenant=t)`);
    raises NotInScope when the school has no scope or `grade` is not among its grades. No grade is named in code."""
    scope = settings.config(conn, "curriculum.scope", tenant=t) or {}
    if not scope.get("subject") or grade not in (scope.get("grades") or []):
        raise NotInScope(f"{grade} is not in this school's curriculum scope")
    return scope["subject"]


_KINDS = """
select i.skill_set_code, i.template from item i
where i.tenant_id = %(t)s and i.status = 'active' and i.skill_set_code is not null and exists (
  select 1 from skill s join topic tp on tp.tenant_id = s.tenant_id and tp.code = s.topic_code
  where s.tenant_id = i.tenant_id and s.rung_code = i.rung_code and s.grade = %(grade)s and tp.subject_code = %(subject)s)
group by 1, 2
union
select s.code, i.template from item i
join skill s on s.tenant_id = i.tenant_id and s.rung_code = i.rung_code and s.grade = %(grade)s
join topic tp on tp.tenant_id = s.tenant_id and tp.code = s.topic_code and tp.subject_code = %(subject)s
where i.tenant_id = %(t)s and i.status = 'active' and i.skill_set_code is null and i.template = 'legacy'
group by 1, 2 order by 1, 2"""

# The questions of one kind: its skill set and template, or (LEGACY, 9 Dec) a question made before skill sets, whose kind
# is its rung's skill with the template 'legacy' (`item_objective` and `evidence_objective` read the same key)
_OF_KIND = """(skill_set_code = %(s)s and template = %(m)s or skill_set_code is null and template = 'legacy'
  and %(m)s = 'legacy' and rung_code in (select rung_code from skill where tenant_id = %(t)s and code = %(s)s))"""

_DONE = """
select 1 from question_objective where tenant_id = %(t)s and skill_set_code = %(s)s and template = %(m)s
  and status <> 'retired'"""

_SHORTLIST = """
select distinct o.code, o.title as name, o.unit as what from skill_registry_link l
join learning_objective_skill los on los.tenant_id = l.tenant_id and los.skill_code = l.registry_skill
join learning_objective o on o.tenant_id = l.tenant_id and o.code = los.lo_code
where l.tenant_id = %(t)s and l.skill_code = %(s)s and o.band = %(grade)s and o.subject_code = %(subject)s
  and not o.retired order by o.code"""

_SAME_UNIT = """
select o.code, o.title as name, o.unit as what from learning_objective o
where o.tenant_id = %(t)s and o.band = %(grade)s and o.subject_code = %(subject)s and not o.retired
  and o.unit in (select unit from learning_objective where tenant_id = %(t)s and code = any(%(have)s))
  and o.code <> all(%(have)s) order by o.code"""

_EXAMPLES = (
    """
select item_key, fmt, stem, spec from item where tenant_id = %(t)s and status = 'active'
  and """
    + _OF_KIND
    + """ order by item_key limit 2"""
)

_WORDS = (
    """
select coalesce(
  (select words from question_type where tenant_id = %(t)s and code = %(m)s),
  (select q.words from question_type q where q.tenant_id = %(t)s and q.code = (
     select fmt from item where tenant_id = %(t)s and status = 'active' and """
    + _OF_KIND
    + """
       group by fmt order by count(*) desc, fmt limit 1)),
  %(m)s) as words"""
)


def _key(kind: Kind) -> str:
    return f"{kind.skill_set_code}/{kind.template}"


def _gap_key(kind: Kind) -> str:
    return GAP_KEY.format(skill_set=kind.skill_set_code, template=kind.template)


def plan(conn: db.Conn, t: db.Id, grade: str) -> tuple[list[Kind], int]:
    """(the kinds to link, each with its inputs and shortlist; how many were skipped): rules 1-3 of the module.
    Raises NotInScope first (via `subject_of`)."""
    subject = subject_of(conn, t, grade)
    row = conn.execute("select name from subject where tenant_id = %s and code = %s", (t, subject)).fetchone()
    name = row["name"] if row else subject
    p: dict[str, Any] = {"t": t, "grade": grade, "subject": subject}
    cap = int(settings.required(conn, MAX_SHORTLIST_KEY))
    kinds, skipped = [], 0
    for r in conn.execute(_KINDS, p).fetchall():
        q = {**p, "s": r["skill_set_code"], "m": r["template"]}
        if conn.execute(_DONE, q).fetchone() or settings.config(
            conn, GAP_KEY.format(skill_set=q["s"], template=q["m"]), tenant=t
        ):
            skipped += 1
            continue
        words = db.one(conn, _WORDS, q)
        inputs = {
            "grade": grade,
            "subject": name,
            "template": q["m"],
            "words": words["words"],
            "examples": [question_text(x) for x in conn.execute(_EXAMPLES, q).fetchall()],
        }
        options = [dict(o) for o in conn.execute(_SHORTLIST, q).fetchall()]
        if options:  # step 3b: the registry candidates, then every other objective of their units, by code
            have = [o["code"] for o in options]
            options += [dict(o) for o in conn.execute(_SAME_UNIT, {**q, "have": have}).fetchall()]
        cut = cap if len(options) > cap else 0
        kinds.append(Kind(q["s"], q["m"], inputs, options[:cap], cut))
    return kinds, skipped


def _worst(conn: db.Conn, sk: dict[str, Any], kind: Kind) -> tuple[float, float, float]:
    """(calls' rupees for one try, the worst case) of one kind; a gap costs nothing."""
    n = len(kind.options)
    if not n:
        return 0.0, 0.0, 0.0
    listing = sum(
        len(o["code"]) + len(o["name"]) + len(o["what"]) for o in kind.options
    )  # the shortlist is sent too
    maker, checker = (
        spend.price(conn, sk, False, extra_chars=listing),
        spend.price(conn, sk, True, extra_chars=listing),
    )
    if n == 1:
        return checker, checker, 0.0
    return maker + checker, 2 * (maker + checker), 0.0


def estimate(conn: db.Conn, t: db.Id, grade: str, sk: dict[str, Any] | None = None) -> Estimate:
    """What a run of `grade` would ask and cost, by code: no call, no row written."""
    sk = sk or skill()
    kinds, skipped = plan(conn, t, grade)
    e = Estimate(len(kinds), skipped, 0, 0, 0, 0, 0.0, 0.0)
    for k in kinds:
        one, worst, _ = _worst(conn, sk, k)
        n = len(k.options)
        e.by_code += n == 1
        e.to_choose += n > 1
        e.gaps += n == 0
        e.calls += 0 if n == 0 else 1 if n == 1 else 2
        e.rupees += one
        e.worst_rupees += worst
    return e


def link(conn: db.Conn, t: db.Id, grade: str, ask: machines.Ask, max_rupees: float | None = None,
         sk: dict[str, Any] | None = None) -> Report:  # fmt: skip
    """The run (rules 1-6 and the ceiling): links, sends back or lists each kind of `grade` not yet done."""
    sk = sk or skill()
    if max_rupees is None:
        max_rupees = settings.required(conn, MAX_RUPEES_KEY)
    kinds, skipped = plan(conn, t, grade)
    rep = Report(kinds=len(kinds), skipped=skipped)

    def counted(purpose: str, variables: dict[str, Any], about: str) -> dict[str, Any]:
        rep.calls += 1
        rep.rupees += spend.price(conn, sk, purpose.endswith(".validate"))
        return ask(purpose, variables, about)

    for i, kind in enumerate(kinds):
        if kind.options and rep.rupees + _worst(conn, sk, kind)[1] > max_rupees:
            rep.left = sum(1 for k in kinds[i:] if k.options)
            rep.stopped = f"the next kind could pass the ceiling of {max_rupees:g} rupees"
            kinds = [k for k in kinds[i:] if not k.options]
            for k in kinds:
                _gap(conn, t, k, rep)
            break
        if not kind.options:
            _gap(conn, t, kind, rep)
        else:
            if kind.cut:
                rep.faults.append(f"{_key(kind)}: shortlist cut at {kind.cut}")
            _link_one(conn, t, sk, kind, counted, rep)
    return rep


def _gap(conn: db.Conn, t: db.Id, kind: Kind, rep: Report) -> None:
    reason = "no objective of the grade under the skill's registry links"
    write_gap(conn, t, kind, reason)
    rep.gaps += 1
    rep.faults.append(f"{_key(kind)}: {reason}")


def _link_one(
    conn: db.Conn, t: db.Id, sk: dict[str, Any], kind: Kind, ask: machines.Ask, rep: Report
) -> None:
    about, checked_by = _key(kind), f"{skill_spec.purpose(SKILL, True)} v{sk['version']}"
    if len(kind.options) == 1:
        made_by, reason, tries = (
            CODE_MAKER,
            "the only objective of the grade under the skill's registry links",
            1,
        )
        rep.by_code += 1
    else:
        made_by, reason, tries = f"{skill_spec.purpose(SKILL)} v{sk['version']}", "", 2
        rep.chosen += 1
    on_list = {o["code"] for o in kind.options}
    last = ""  # the last pick that was on the list, kept through a later try that picks nothing usable
    failures, checker_ran = "", False
    for _ in range(tries):
        if len(kind.options) > 1:
            inputs = {**kind.inputs, "failures": failures} if failures else kind.inputs
            out = machines.choose(sk, inputs, kind.options, ask, about)
            pick = (out.output or {}).get("choice") or []
            on = bool(pick) and pick[0] in on_list
            if on:
                last, reason = pick[0], (out.output or {}).get("reason", "")
            faults = out.faults or ([] if on else ["the pick is not on the list"])
            if on and not out.faults:
                faults, checker_ran = check(sk, kind, last, ask), True
        else:
            last = kind.options[0]["code"]
            faults, checker_ran = check(sk, kind, last, ask), True
        if not faults:
            break
        failures = "\n".join(f"- {f}" for f in faults)
    if not faults:
        write_link(conn, t, kind, last, "checked", made_by, checked_by, reason)
        rep.checked += 1
    elif last:
        write_link(
            conn, t, kind, last, "sent_back", made_by, checked_by if checker_ran else None, "; ".join(faults)
        )
        rep.sent_back += 1
        rep.faults.append(f"{about}: {'; '.join(faults)}")
    else:
        write_gap(conn, t, kind, "; ".join(faults))
        rep.gaps += 1
        rep.faults.append(f"{about}: {'; '.join(faults)}")


def check(sk: dict[str, Any], kind: Kind, code: str, ask: machines.Ask) -> list[str]:
    """The checker's faults for linking `kind` to objective `code` (rule 5); [] is a pass. One call."""
    listing = "\n".join(f"{o['code']} | {o['name']} | {o['what']}" for o in kind.options)
    return machines.validate(sk, kind.inputs, {"choice": [code]}, ask, _key(kind), listing)


def write_link(conn: db.Conn, t: db.Id, kind: Kind, code: str, status: str, made_by: str, checked_by: str | None,
               reason: str) -> None:  # fmt: skip
    """One `question_objective` row; `status` is `checked` or `sent_back`, anything else raises ValueError."""
    if status not in ("checked", "sent_back"):
        raise ValueError(f"a run writes checked or sent_back, never {status}")
    conn.execute(
        "insert into question_objective (tenant_id, skill_set_code, template, lo_code, reason, status, made_by,"
        " checked_by) values (%s, %s, %s, %s, %s, %s, %s, %s)",
        (t, kind.skill_set_code, kind.template, code, reason, status, made_by, checked_by),
    )


def write_gap(conn: db.Conn, t: db.Id, kind: Kind, reason: str) -> None:
    """The kind's gap-list row (rule 4, none), through `settings.put`."""
    settings.put(conn, _gap_key(kind), reason, tenant=t, description=f"No objective found for {_key(kind)}")
