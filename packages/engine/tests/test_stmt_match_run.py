"""Every machine Cambridge link names a run that exists (13 Dec): `stmt-match` and `stmt-gaps` once kept the run id
only in memory, so 342 links of 9 Dec pointed at no `flow_run`. A run now begins with its own row."""

import inspect
import os
import uuid

import pytest

from engine.core import db
from engine.w1_bank import cli_stmt_match
from engine.w1_bank import stmt_match as sm


@pytest.fixture
def world():
    if not os.getenv("DATABASE_URL"):
        pytest.skip("needs DATABASE_URL (see .env.example)")
    with db.connect() as c:
        t = c.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
        tag = uuid.uuid4().hex[:6].upper()
        band, fw = f"Z{tag[:3]}", f"ZT-{tag}"
        c.execute(
            "insert into grade (tenant_id, code, name, ord) values (%s, %s, 'Placeholder grade', 900)",
            (t, band),
        )
        c.execute(
            "insert into framework (tenant_id, code, name, publisher, kind)"
            " values (%s, %s, 'Placeholder', 'Placeholder', 'national')",
            (t, fw),
        )
        c.execute(
            "insert into framework_statement (tenant_id, framework_code, code, kind, text)"
            " values (%s, %s, 'S1', 'competency', 'placeholder words')",
            (t, fw),
        )
        lo = f"LO-{tag}-LO1"
        c.execute(
            "insert into learning_objective (tenant_id, code, band, subject, unit, title, signal)"
            " values (%s, %s, %s, 'Maths', 'Number', 'Count things', 'Foundational')",
            (t, lo, band),
        )
        yield c, t, fw, lo
        c.rollback()


def test_a_run_begins_with_its_own_flow_run_row_and_every_link_it_makes_names_it(world):
    c, t, fw, lo = world
    run = sm.begin_run(c, t, {"framework": fw, "band": "G2", "version": 2, "sample": None})
    row = c.execute("select flow, status, request from flow_run where id = %s", (run,)).fetchone()
    assert (row["flow"], row["status"], row["request"]["framework"]) == (sm.RUN_FLOW, "ok", fw)
    a = sm.Answer(sm.Statement(fw, "S1", "w", None), matches=[sm.Match(lo, "meets", 0.9, "r")])
    assert sm.record(c, t, run, a) == 1
    orphans = c.execute(
        "select count(*) as n from objective_statement o where o.tenant_id = %s and o.framework_code = %s"
        " and not exists (select 1 from flow_run f where f.id = o.proposal_id)",
        (t, fw),
    ).fetchone()["n"]
    assert orphans == 0
    assert sm.revert(c, t, run) == 1, "the run is still undone as a whole"


def test_a_run_that_writes_links_never_makes_its_id_in_memory():
    src = inspect.getsource(cli_stmt_match)
    assert src.count("sm.begin_run(") == 2, "stmt-match --apply and stmt-gaps --apply"
    assert "run = uuid.uuid4()" not in src
    assert "sm.begin_run(conn, tenant, what) if write else uuid.uuid4()" in src, "a dry run writes no row"
