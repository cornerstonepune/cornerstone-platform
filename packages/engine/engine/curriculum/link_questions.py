"""`engine curriculum link-questions`: every kind of maths question in scope gets one objective (ADR 0195 items 3, 4, 8).

A KIND is one (skill set, template): its questions are all made by one rule, so one `question_objective` row says which
objective all of them count towards. The run, for one grade of config `curriculum.scope`:

1. kinds    distinct (`item.skill_set_code`, `item.template`) of the school's active items whose `rung_code` names a
            `skill` of that grade whose topic's `subject_code` is the scope's subject. Ordered by skill set, then template.
2. skip     a kind holding a `question_objective` row whose status is not `retired` (draft, checked, signed, live, or
            `sent_back`, which waits for the signer at G1), or a gap-list row, is skipped: a run never repeats work.
3. shortlist by code: the kind's skills' registry links (`skill_registry_link.registry_skill`) → the objectives under
            those registry skills (`learning_objective_skill`), of the same grade (`learning_objective.band`), the
            scope's subject, not retired; each as {code, name: title, what: unit}, ordered by code, no repeats.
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
from engine.skills import machines

SKILL = "question-objective"
CODE_MAKER = "code:shortlist"
GAP_KEY = "curriculum.gap.kind.{skill_set}.{template}"
DEFAULT_MAX_RUPEES = 1500.0  # issue #1305: a run's ceiling unless --max-rupees says otherwise


class NotInScope(ValueError):
    """The grade is not one of config `curriculum.scope`'s grades, or the school has no scope: nothing is read or asked."""


@dataclass
class Kind:
    skill_set_code: str
    template: str
    inputs: dict[str, Any]  # the skill's input, as contract.json says (no `failures`)
    options: list[dict[str, str]]  # the shortlist: {code, name, what}, by code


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
    raise NotImplementedError


def plan(conn: db.Conn, t: db.Id, grade: str) -> tuple[list[Kind], int]:
    """(the kinds to link, each with its inputs and shortlist; how many were skipped): rules 1–3 of the module.
    Raises NotInScope first (via `subject_of`)."""
    raise NotImplementedError


def estimate(conn: db.Conn, t: db.Id, grade: str, sk: dict[str, Any] | None = None) -> Estimate:
    """What a run of `grade` would ask and cost, by code: no call, no row written."""
    raise NotImplementedError


def link(conn: db.Conn, t: db.Id, grade: str, ask: machines.Ask, max_rupees: float = DEFAULT_MAX_RUPEES,
         sk: dict[str, Any] | None = None) -> Report:  # fmt: skip
    """The run (rules 1–6 and the ceiling): links, sends back or lists each kind of `grade` not yet done."""
    raise NotImplementedError


def check(sk: dict[str, Any], kind: Kind, code: str, ask: machines.Ask) -> list[str]:
    """The checker's faults for linking `kind` to objective `code` (rule 5); [] is a pass. One call."""
    raise NotImplementedError


def write_link(conn: db.Conn, t: db.Id, kind: Kind, code: str, status: str, made_by: str, checked_by: str,
               reason: str) -> None:  # fmt: skip
    """One `question_objective` row; `status` is `checked` or `sent_back`, anything else raises ValueError."""
    raise NotImplementedError


def write_gap(conn: db.Conn, t: db.Id, kind: Kind, reason: str) -> None:
    """The kind's gap-list row (rule 4, none), through `settings.put`."""
    raise NotImplementedError
