"""An admitted child's fee is raised with the handover (ADR 0230): a child the admissions route hands over for a year
whose plan the school computes gets that year's lines at once, as `engine fees raise` would make them; the same lead
again, or a raise of the year after it, adds nothing. Every person is made up; rolled back."""

import os
import uuid
from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from engine.api import deps
from engine.api.app import app
from engine.api.routes import admissions
from engine.core import db
from engine.fees import charges
from tests import fee_rows, rows
from tests.fee_rows import YEAR

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
KEY = "the-portals-key"


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        rows.this_year(c, s["tenant"])
        monkeypatch.setenv(admissions.KEY_ENV, KEY)
        yield c, s
        c.rollback()


def _lines(c, child, plan):
    return c.execute(
        "select kind, amount from fee_charge c where c.child_id = %s and c.plan_id = %s" + charges.LIVE,
        (child, plan),
    ).fetchall()


def test_a_child_handed_over_for_a_computed_year_is_charged_at_once_and_only_once(school):
    c, s = school
    body = {
        "lead": str(uuid.uuid4()),
        "by": "staff@example.com",
        "child": {"first": "Newkid", "last": "Feefamily", "birthday": date(2018, 6, 1).isoformat()},
        "year": YEAR,
        "grade": "G3",
        "parents": [{"first": "Newmum", "phone": "9222222201"}],
    }
    app.dependency_overrides[deps.get_conn] = lambda: c
    try:
        with TestClient(app) as client:
            first = client.post("/admissions/admit", json=body, headers={"X-Admissions-Key": KEY})
            again = client.post("/admissions/admit", json=body, headers={"X-Admissions-Key": KEY})
    finally:
        app.dependency_overrides.clear()
    assert first.status_code == 200 and again.json()["already"]
    child, family = first.json()["child"], first.json()["family"]
    lines = _lines(c, child, s["plan"])
    assert any(x["kind"] == "instalment" for x in lines)
    raised = charges.raise_year(c, YEAR, by="a test", family=family)
    assert raised["charged"] == 0 and raised["lines"] == 0
    total = sum((x["amount"] for x in lines), Decimal(0))
    assert sum((x["amount"] for x in _lines(c, child, s["plan"])), Decimal(0)) == total
