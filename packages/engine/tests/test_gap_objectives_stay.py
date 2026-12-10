"""10 Dec 2026: the 36 objectives `stmt-gaps` made on live were all retired by the next apply-seed (`_retire_orphans`):
an N-code outside the files' ledger counted as an orphan even while a framework code was held by it. And codes skipped
numbers (N156, N158, N161). A gap's objective stays live, and two in one band take the next two numbers."""

import re
import uuid

from engine.w1_bank import new_lo_ledger
from engine.w1_bank import stmt_gaps as sm
from tests.test_stmt_gaps import FW, school  # noqa: F401 (the fixture)


def test_a_gap_objective_is_no_orphan_and_codes_run_on_without_holes(school):  # noqa: F811
    c, t = school
    placed, _ = sm.by_home(c, sm.gaps(c, t, FW))
    run = uuid.uuid4()
    made, _ = sm.fill(c, t, run, placed, "someone@school.invalid")
    rows = c.execute(
        "select lo_code from objective_statement where tenant_id = %s and proposal_id = %s order by lo_code",
        (t, run),
    ).fetchall()
    codes = [r["lo_code"] for r in rows]
    assert len(codes) == made == 3
    ledger = {"codes": {"G1": {"some-ref": "LO-G1-N999"}}}  # a ledger that names none of them
    assert not {o["code"] for o in new_lo_ledger.orphans(c, t, ledger)} & set(codes), (
        "a code held is no orphan"
    )
    g2 = sorted(int(re.search(r"N(\d+)$", x).group(1)) for x in codes if x.startswith("LO-G2-"))
    assert len(g2) == 2 and g2[1] == g2[0] + 1, f"two gaps in one band take the next two numbers, not {g2}"
