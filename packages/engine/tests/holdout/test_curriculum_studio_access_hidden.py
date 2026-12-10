"""Access (ADR 0211): a person without the `curriculum` right is refused on every Curriculum Studio route, before
anything is read, priced, started, paused or written; a sign-in not on the staff list is refused the same way."""

import os

import pytest

from tests import rows, studio_rows
from tests.studio_runs import H, _in_scope, _lead
from tests.studio_runs import engine as engine  # the run routes' fixture, on the test's transaction

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _calls(build: str, run: str, actor: str):
    fix = {"actor": actor, "build": build, "step": "objectives", "kind": "answer", "key": "TST-LO-1"}
    return [
        ("get", "/studio/builds", {"params": {"actor": actor}}),
        ("get", f"/studio/builds/{build}", {"params": {"actor": actor}}),
        ("post", "/studio/fixes", {"json": {**fix, "change": {"wording": "x"}}}),
        ("get", f"/studio/builds/{build}/steps/units/estimate", {"params": {"actor": actor}}),
        ("post", "/studio/runs", {"json": {"actor": actor, "build": build, "step": "units"}}),
        ("post", f"/studio/runs/{run}/pause", {"json": {"actor": actor}}),
    ]


@pytest.mark.parametrize("who", ["office", "stranger"])
def test_every_studio_route_refuses_a_person_without_the_curriculum_right(engine, who):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    run = conn.execute(
        "insert into flow_run (tenant_id, flow, trigger, request) values (%s, 'curriculum.studio', 't', %s)"
        " returning id::text as id",
        (rows.tenant(conn), f'{{"build": "{made["id"]}", "step": "units"}}'),
    ).fetchone()["id"]
    actor = _lead(conn, "office") if who == "office" else "nobody@cornerstone.test"
    before = conn.execute(
        "select (select count(*) from curriculum_fix) + (select count(*) from flow_run) as n"
    ).fetchone()["n"]
    for method, path, kw in _calls(made["id"], run, actor):
        got = getattr(client, method)(path, headers=H, **kw)
        assert got.status_code == 403, (path, got.status_code, got.text)
        assert set(got.json()) == {"detail"}, path
    after = conn.execute(
        "select (select count(*) from curriculum_fix) + (select count(*) from flow_run) as n"
    )
    assert after.fetchone()["n"] == before
    assert conn.execute("select status from flow_run where id = %s", (run,)).fetchone()["status"] == "running"
