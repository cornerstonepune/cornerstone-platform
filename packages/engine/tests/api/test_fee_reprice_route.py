"""POST /fees/reprice (ADR 0178): the families page's "change next year" asks the engine, which moves the programme
and reprices the charged year in one transaction. Staff only; a child of another school is not found; a refusal is
the engine's words. Every person is made up; rolled back."""

import os

import pytest
from fastapi.testclient import TestClient

from engine.api import deps
from engine.api.app import app
from engine.fees import charges
from tests import rows
from tests.fee_rows import YEAR
from tests.test_fee_reprice import school  # noqa: F401  (Arjun G3 and Riya K2, one family)

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def ask(school, monkeypatch):  # noqa: F811
    c, s = school
    _, email = rows.a_member_of_staff(c)
    monkeypatch.setenv("ENGINE_KEY", "k")
    app.dependency_overrides[deps.get_conn] = lambda: c
    try:
        with TestClient(app, headers={"X-Engine-Key": "k"}) as client:

            def post(child, grade="G1", why="stays a year less", actor=email):
                return client.post(
                    "/fees/reprice",
                    json={
                        "actor": actor,
                        "child_id": str(child),
                        "year_label": YEAR,
                        "grade_code": grade,
                        "campus_id": str(s["gurukul"]),
                        "daycare": False,
                        "why": why,
                    },
                )

            yield c, s, post
    finally:
        app.dependency_overrides.clear()


def test_the_office_s_change_reprices_and_says_before_and_after(ask):
    c, s, post = ask
    charges.raise_year(c, YEAR, by="a test")
    got = post(s["riya"])
    assert got.status_code == 200, got.text
    body = got.json()
    assert body["repriced"] is True
    assert body["before"] == "₹2,88,500" and body["after"].startswith("₹")


def test_refusals_are_the_engine_s_words(ask):
    c, s, post = ask
    assert post(s["riya"], why=" ").status_code == 422
    assert "Say the reason" in post(s["riya"], why=" ").json()["detail"]
    assert post(s["riya"], actor="nobody@nowhere.test").status_code == 403
    other = c.execute(
        "insert into tenant (slug, name) values ('elsewhere-x', 'Elsewhere') returning id"
    ).fetchone()["id"]
    stranger = c.execute(
        "insert into child (tenant_id, band) values (%s, 'K2') returning id", (other,)
    ).fetchone()["id"]
    assert post(stranger).status_code == 404
