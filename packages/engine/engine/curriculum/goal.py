"""`engine curriculum goal <name>`: each sentence of slice `curriculum-maths` (scoreboard.json, ADR 0195), read from a database.

`loop scoreboard` runs these with `--live`: a line is LIVE only when its check reads the live database and passes. Each prints
one line, `PASS <name>: <counts>` or `FAIL <name>: <counts>`, never a child's or a person's name. A check fails on an empty
school: nothing to count is never done. A line that needs a person (a sample, a signer, an educator's view) or a step not built
yet fails and says what is missing; it never passes by default."""

from collections.abc import Callable

from engine.core import db
from engine.core.live import LIVE_ENV, url  # the one rule for --live (a local copy never passes for live)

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

# Grades 1 to 4 maths (ADR 0195 item 9): the objectives and questions every check of this slice counts.
GRADES = ("G1", "G2", "G3", "G4")
SUBJECT = "NUM"


def run(conn: db.Conn, name: str) -> tuple[bool, str]:
    """→ (passed, the line to print) for the check called `name`; an unknown name raises KeyError."""
    ok, counts = CHECKS[name](conn)
    return ok, f"{'PASS' if ok else 'FAIL'} {name}: {counts}"


def a1_question_objective(conn: db.Conn) -> tuple[bool, str]:
    """Every active Grades 1–4 maths question leads, through a live `question_objective`, to one objective that has a
    competency (an `objective_statement`) or says "none" with a reason, and a source (`source_text` or a statement).
    Counts: questions, with an objective, of those with a competency or a reason, with a source. Fails on 0 questions."""
    raise NotImplementedError


def a2_lesson_arc(conn: db.Conn) -> tuple[bool, str]:
    """Every live lesson has Engage, Understand and Connect each with a step, and Engage names a kind and no book page.
    The database already refuses the rest (ADR 0195 item 6); this counts live lessons and any that slipped past. Fails on
    0 live lessons: no lesson is not done."""
    raise NotImplementedError


def a5_maker_checker_signer(conn: db.Conn) -> tuple[bool, str]:
    """Every live or signed `curriculum_unit`, `lesson` and `question_objective` row has a maker, a checker that is not
    the maker and a signer (a live lesson also a countersigner). Fails on 0 such rows."""
    raise NotImplementedError


def a7_one_home(conn: db.Conn) -> tuple[bool, str]:
    """Among Grades 1–4 maths objectives not retired: none under two or more skills, none in no unit, no two with the same
    title in one grade; and every confirmed maths answer (`evidence_event` with `confirmed_by`, from an `item_result`) still
    reaches an active question. Counts each."""
    raise NotImplementedError


def d1_answers_shown(conn: db.Conn) -> tuple[bool, str]:
    """Every confirmed maths answer (`evidence_event` → `item_result` → `item`) reaches an objective and a level through
    `item_objective`. Counts: confirmed answers, reaching an objective. Fails on 0 confirmed answers."""
    raise NotImplementedError


def d5_questions_per_level(conn: db.Conn) -> tuple[bool, str]:
    """Every Grades 1–4 maths objective not retired has 5 or more active questions (through `item_objective`) at each of
    Easy, Medium, Hard and Advance, or a gap-list row (`config` `curriculum.gap.<lo code>` with a reason). Counts:
    objectives, full, on the gap list, neither."""
    raise NotImplementedError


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
