"""The maker's question counts are read from an index, never from the question bank's table (ADR 0130).

`countedSkillSets` (apps/web/lib/queries.ts) counts active generated questions per skill and level on every load of
/children/assessments?make=. Live read 17,721 pages for it (mean 5.9 s, the page's 8 s passed); item_skill_set_idx
does not know `source`, so each row was checked in the table. Migration 20270224090000 adds an index holding exactly
those rows. This holds the plan of the query as the website sends it, one text[] parameter (`prepare: false`, so planned
for its values), and the generic plan as well.
"""

import psycopg
import pytest

from engine.core import db

# The item half of countedSkillSets' query, word for word.
COUNTS = """
    select skill_set_code as code, difficulty, count(*)::int as n, 'counts' as what from item
    where status = 'active' and source = 'generated' and skill_set_code = any($1::text[])
    group by 1, 2"""


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def _scans_of_item(plan):
    own = [(plan["Node Type"], plan.get("Index Name"))] if plan.get("Relation Name") == "item" else []
    return own + [s for p in plan.get("Plans", []) for s in _scans_of_item(p)]


def test_the_makers_counts_are_answered_from_the_generated_counts_index(conn):
    codes = conn.execute("select coalesce(array_agg(code), '{}') as c from skill").fetchone()["c"]
    with psycopg.ClientCursor(conn) as cur:  # as text, so a generic plan's $1 stays unbound
        plans = {
            # planned for any list, as the driver's reused prepared statement is
            "generic": cur.execute(f"explain (generic_plan, format json) {COUNTS}").fetchone(),
            # planned for every skill's code, the longest list the maker sends
            "every skill": cur.execute(
                f"explain (format json) {COUNTS.replace('$1', '%s')}", [codes]
            ).fetchone(),
        }
    for name, row in plans.items():
        scans = _scans_of_item(row["QUERY PLAN"][0]["Plan"])
        assert scans == [("Index Only Scan", "item_generated_counts_idx")], (
            f"the maker's counts ({name} plan) read item as {scans}, not from item_generated_counts_idx alone"
        )
