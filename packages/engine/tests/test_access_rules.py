"""CP-3 guards the Athena proofs do not hold: the registry is well formed and the helpers can read what they decide on.

The behaviour (who sees what) is proved in specs/CP-3/proofs; these read the structure back from the database."""

import os

import pytest

from engine.core import db

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

HELPERS = [
    "internal.resolve_staff()",
    "public.signed_in_staff()",
    "public.my_tenant()",
    "public.my_reach(text)",
    "public.my_ids(text,text)",
]


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def test_every_listed_table_has_a_tenant_column_and_its_key_column(conn):
    # child data names a key column; a school-wide row (CP-4) names none
    for r in conn.execute(
        "select schema_name, table_name, key_column from access_table where data_class = 'child_data'"
    ).fetchall():
        cols = {
            c["column_name"]
            for c in conn.execute(
                "select column_name from information_schema.columns where table_schema = %s and table_name = %s",
                (r["schema_name"], r["table_name"]),
            ).fetchall()
        }
        assert {"tenant_id", r["key_column"]} <= cols, r


def test_every_helper_is_owned_by_a_role_that_bypasses_row_security_and_is_closed_to_the_public(conn):
    for h in HELPERS:
        row = conn.execute(
            "select r.rolsuper or r.rolbypassrls as ok, p.prosecdef, p.proacl::text as acl from pg_proc p"
            " join pg_roles r on r.oid = p.proowner where p.oid = to_regprocedure(%s)",
            (h,),
        ).fetchone()
        assert row and row["ok"] and row["prosecdef"], h
        assert "anon=" not in (row["acl"] or "") and "authenticated=" not in (row["acl"] or ""), h
        assert not (row["acl"] or "").startswith("{=") and ",=X" not in (row["acl"] or ""), h


def test_a_group_with_no_reach_row_means_none(conn):
    """my_reach reads 'none' for a kind it has no row for."""
    assert conn.execute("select public.my_reach('no_such_kind') as r").fetchone()["r"] == "none"


def test_a_rule_asks_for_the_reach_as_one_yes_or_no_the_planner_can_use(conn):
    """A rule that compares a sub-select's value to a constant (`(select my_reach('papers')) = 'all'`) is estimated at
    0.5%, so every guarded table is planned as one row and a page re-reads the roll once per row: the paper list took
    2.4 s and My day's counts 3.5 s on CI's own data (ADR 0149). Asked inside the sub-select
    (`(select my_reach('papers') = 'all')`) it is an unknown boolean, estimated at a half, and the plans are right."""
    rules = conn.execute(
        "select schemaname || '.' || tablename as t, coalesce(qual, '') || ' ' || coalesce(with_check, '') as rule"
        " from pg_policies where policyname = 'web_rule'"
    ).fetchall()
    assert rules, "no web_rule policy was found at all"
    outside = [r["t"] for r in rules if "AS my_reach) = " in r["rule"]]
    assert outside == [], (
        f"these rules compare the reach outside their sub-select, so their tables plan as one row: {outside}"
    )
