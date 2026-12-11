"""Make papers for a class in one call: `POST /focus/plans` answers, for each child, exactly what
`GET /child/{id}/focus` answers alone (the class page asked child by child and took 8 s on live, 11 Dec 2026)."""

import os

import pytest
from fastapi.testclient import TestClient

from engine.api import deps
from engine.api.app import app
from engine.core import db
from tests.rows import a_child_in

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

KEY = "test-engine-key"
HEADERS = {"X-Engine-Key": KEY}
WEEK = "2026-W39"


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


@pytest.fixture
def client(conn, monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", KEY)
    app.dependency_overrides[deps.get_conn] = lambda: (yield conn)
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def test_a_class_at_once_is_each_child_alone(conn, client):
    tenant = conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
    kids = [str(a_child_in(conn, "PLANSTEST", "G2", str(n), tenant)) for n in (1, 2)]
    draws = {kids[1]: 2}
    many = client.post("/focus/plans", headers=HEADERS, json={"week": WEEK, "children": kids, "draws": draws})
    assert many.status_code == 200
    for k in kids:
        one = client.get(f"/child/{k}/focus", headers=HEADERS, params={"week": WEEK, "draw": draws.get(k, 0)})
        assert many.json()[k] == one.json()


def test_a_bad_child_id_is_refused(client):
    r = client.post("/focus/plans", headers=HEADERS, json={"week": WEEK, "children": ["not-a-child"]})
    assert r.status_code == 404
