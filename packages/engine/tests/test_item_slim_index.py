"""Counts over the question bank are read from item_slim_idx, never from item's 140 MB table (ADR 0214).

Live's item rows carry long jsonb, so a full scan reads the table from disk on every count (10 Dec 2026: 1.7-4.5 s for one
column, 12.8 s for the bank's totals). Each query below is the item part of a real count, written with only the short
columns; with sequential scans priced out, Postgres must be able to answer it from the slim index alone.
"""

import pytest

from engine.core import db

COUNTS = {
    # apps/web/lib/queries-bank.ts bankTotals
    "bank totals": """
      select count(*) filter (where i.status = 'active')::int as bank, count(*) filter (where i.status = 'retired')::int as retired
      from item i where i.source = 'generated'""",
    # engine/curriculum/goal.py _WITH qs
    "goal questions": """
      select count(*) filter (where i.status = 'active') from item i
      where i.tenant_id is not null and i.rung_code is not null""",
    # the view item_objective's item columns
    "objective links": """
      select count(distinct (i.skill_set_code, i.template, i.difficulty)) from item i where i.status = 'active'""",
}


def _scans_of_item(plan):
    own = [(plan["Node Type"], plan.get("Index Name"))] if plan.get("Relation Name") == "item" else []
    return own + [s for p in plan.get("Plans", []) for s in _scans_of_item(p)]


@pytest.mark.parametrize("name", list(COUNTS))
def test_counts_over_the_bank_need_only_the_slim_index(name):
    with db.connect() as c:
        c.execute("set local enable_seqscan = off")
        c.execute("set local enable_bitmapscan = off")
        plan = c.execute(f"explain (format json) {COUNTS[name]}").fetchone()["QUERY PLAN"][0]["Plan"]
        c.rollback()
    scans = _scans_of_item(plan)
    assert scans and all(kind == "Index Only Scan" for kind, _ in scans), f"{name} reads item as {scans}"
