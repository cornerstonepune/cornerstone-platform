"""Running a step of a curriculum in the Studio (ADR 0211, #1393): `GET /studio/builds/{id}/steps/{key}/estimate` prices a
step by code before anything is spent (a code step costs nothing); `POST /studio/runs` starts one step of one build, or only
some of its rows, as a `flow_run` worked in the background by the same engine functions the `curriculum run` workflow calls;
`POST /studio/runs/{id}/pause` stops it between items; `GET /studio/builds/{id}` shows each step's latest run. The model is
faked at its adapter (`llm.generate`); the website's calls and the background work share the test's transaction, rolled
back. The rows are tests/studio_rows.py's."""

import json
import os
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient

from engine.api import deps
from engine.api.app import app
from engine.core import db, settings
from engine.core.staff_write import grant
from tests import rows, studio_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
KEY = "test-engine-key"
H = {"X-Engine-Key": KEY}


@pytest.fixture
def engine(monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", KEY)
    with db.connect() as conn:

        class Shared:  # the background work's own connection is the test's transaction; its commits keep nothing
            def __getattr__(self, name):
                return getattr(conn, name)

            def commit(self):
                pass

        monkeypatch.setattr(db, "connect", contextmanager(lambda: (yield Shared())))
        app.dependency_overrides[deps.get_conn] = lambda: conn
        try:
            with TestClient(app) as client:
                yield client, conn
        finally:
            app.dependency_overrides.clear()
            conn.rollback()


def _lead(conn, role="curriculum_lead"):
    sid, email = rows.a_member_of_staff(conn)
    grant(conn, rows.tenant(conn), sid, role, settings.school_today(conn), "test")
    return email


def _in_scope(conn):
    """The build's grade is in the school's curriculum scope, as maths G1-G4 are."""
    conn.execute(
        "update config set value = jsonb_set(value, '{grades}', (value -> 'grades') || %s::jsonb)"
        " where tenant_id = %s and key = 'curriculum.scope'",
        (json.dumps([studio_rows.GRADE]), rows.tenant(conn)),
    )


def _estimate(client, email, build, step, **params):
    return client.get(
        f"/studio/builds/{build}/steps/{step}/estimate", headers=H, params={"actor": email, **params}
    )


def test_ordering_into_units_is_code_and_its_estimate_is_nothing(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    got = _estimate(client, _lead(conn), made["id"], "units")
    assert got.status_code == 200, got.text
    assert got.json()["estimate"]["rupees"] == 0
    assert got.json()["estimate"]["items"] == 3  # the three live objectives with no unit yet
