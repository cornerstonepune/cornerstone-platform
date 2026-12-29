"""The core every pull request runs stays small, and every line of its list names a real test (Nimish, 17 Nov 2026).

The full suite runs nightly (.github/workflows/nightly.yml). The core is tests/core.txt for the engine and the `@core` tag
for the browser. Growing it past its budget is a deliberate edit of the numbers below, never a silent drift.
"""

import re
import subprocess
import sys
from pathlib import Path

import yaml

from engine.core import db
from tests.conftest import core_entries, is_core

ENGINE = Path(__file__).resolve().parent.parent
WEB_TESTS = ENGINE.parent.parent / "apps" / "web" / "tests"

# The budget: about 350 tests across the engine and the browser, and under 10 minutes of wall time on CI. The browser's
# share is counted by tag: one `@core` per test title.
# +1 ADR 0111 (F.N 10 words), +2 ADRs 0130 and 0136: migrations that run on live, +2 ADR 0137: wrong answers settled alone
# +25 ADR 0143: the family record (School-OS F1): who reaches it, the rule, the import, the live checks
# +2 ADR 0149: the access rule's shape, which decided every page's plan (the two that keep it are cheap and structural)
# +2 ADR 0147: the parent desk's WhatsApp sign-in and relay access tests (main, 7 Dec)
# +2 ADR 0161: a payment clears the oldest charge first across fee years, and pay-in-full waits for last year's debt
# +1 #1209 (ADR 0150): a chat's message with no words is named on the parent desk (one queue + ticket test)
# +1 #1223 (ADR 0150): a note for staff leaves a desk ticket's state and wait as they were
ENGINE_CORE_MAX = 321  # +3 ADR 0330: one home for each figure; +7 ADR 0325: what a merge skips, and what of the website never takes the short route; +2 ADR 0277: who sees a 1:1, no name reaches the 1:1 model; +1 ADR 0248 item 8: next payment never reads Rs 0; +2 ADR 0240: red observation words kept to class minders, a stranger refused; +2 ADR 0235: who changes a document, who opens one kept to roles; +5 ADR 0233: the ticket dashboard, a story's levels, the change log; +14 ADR 0233: parent tickets (clock, story, who sees, escalation, the alert door, the mail wire); +1 ADR 0220: a curriculum upload's new objective is a person's; +3 ADR 0220: bulk uploads, checked then saved whole, a claim's category from its note; +2 ADR 0219: admissions handover; +4 core.txt 13: four text-only rules that slipped through PRs (nightly 9 Dec); +2 ADR 0195: the curriculum goal checks; +2 ADR 0194: tidy, check records; +3 ADR 0184: upload any papers (engine)
BROWSER_CORE_MAX = 120
CORE_MAX = 441  # +3 ADR 0330: one home for each figure (engine); +7 ADR 0325: the short route (engine, test_ci_plan.py); +2 ADR 0277: who sees a 1:1, no name reaches the 1:1 model (engine); +1 ADR 0248 item 8: next payment never reads Rs 0 (engine); +2 ADR 0240: observations, red words and a stranger (engine); +2 ADR 0236: the bell and menu counts, no bell without the right (u236 @core); +2 ADR 0235: documents, who changes one and who opens one kept to roles (engine); +5 ADR 0233: the 4 u232 @core tests and one more tagged since, not counted when the desk drawings were built; +9 ADR 0233: the ticket dashboard (5 engine, 4 u233 @core); +14 ADR 0233: parent tickets (engine); +2 ADR 0220: curriculum upload (1 engine, 1 u222 @core); +4 ADR 0220: bulk uploads (3 engine, 1 u221 @core); +2 ADR 0219: admissions handover (engine); +4 core.txt 13: four text-only rules that slipped through PRs (nightly 9 Dec, engine); +2 ADR 0195: the curriculum goal checks (engine); +1 #1249: u184 upload papers web test tagged @core (merged 9 Dec, budget not raised); +1 ADR 0190 item 3b: a daycare row follows the class match (engine); +2 ADR 0194: tidy twice, check records (engine); +1 ADR 0190: an educator sees only their classes on Attendance (u190, @core); +2 ADR 0186: an entity's one home and EntityLink (u186, @core); +4 ADR 0184: upload any papers (3 engine, 1 u184 @core); +1 ADR 0176: the fee desk by grade (u175-fee-by-grade, @core); +1 ADR 0174: not continuing (u174, @core); +1 ADR 0175: the office copies a sign-in link (u175, @core); +1 ADR 0172: see as parent (u172, @core); +1 ADR 0161 item 5: the payment marked for a year (u169, @core); +3 ADR 0165: receipts office and parent pages (@core); +2 ADR 0166: the register pages (@core); +2 ADR 0167: the leave pages (@core); +2 #1209 the desk names a message with no words (engine) and the filter box follows the address (u163); +2 #1223 a note moves no ticket (engine) and the oldest wait in words (u165)


def collected():
    out = subprocess.run(
        [sys.executable, "-m", "pytest", "--collect-only", "-q", "-p", "no:cacheprovider", "-o", "addopts="],
        cwd=ENGINE,
        capture_output=True,
        text=True,
        check=False,
    ).stdout
    return [x for x in out.splitlines() if "::" in x]


def browser_core_count():
    return sum(
        len(re.findall(r"@core\b", p.read_text(encoding="utf-8"))) for p in WEB_TESTS.glob("*.spec.ts")
    )


def test_every_line_of_the_core_list_names_a_test_that_exists():
    ids = collected()
    missing = [e for e in core_entries() if not any(is_core(i, {e}) for i in ids)]
    assert not missing, f"tests/core.txt names tests that do not exist (renamed or deleted?): {missing}"


def test_the_core_stays_inside_its_budget():
    entries = set(core_entries())
    engine = sum(1 for i in collected() if is_core(i, entries))
    browser = browser_core_count()
    assert engine <= ENGINE_CORE_MAX, (
        f"the engine core is {engine} tests, its budget {ENGINE_CORE_MAX}: move some to nightly"
    )
    assert browser <= BROWSER_CORE_MAX, (
        f"the browser core is {browser} tests, its budget {BROWSER_CORE_MAX}: move some to nightly"
    )
    assert engine + browser <= CORE_MAX, f"the core is {engine + browser} tests, its budget {CORE_MAX}"


def test_the_core_is_not_empty():
    assert sum(1 for i in collected() if is_core(i, set(core_entries()))) >= 50
    assert browser_core_count() >= 10


def test_ci_counts_the_browser_core_it_ran_against_the_same_budget():
    """A `@core` tag on a describe inside a loop is one tag and many tests (u90: 2 tags, 54 tests), so the source count
    above is a floor; the browser core job counts the tests it ran, against this file's budget."""
    ci = yaml.safe_load((db.REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text())
    (step,) = [
        s
        for s in ci["jobs"]["browser-core"]["steps"]
        if s.get("name") == "the browser core inside its budget"
    ]
    assert f"n > {BROWSER_CORE_MAX})" in step["run"] and "s.expected + s.flaky" in step["run"]
