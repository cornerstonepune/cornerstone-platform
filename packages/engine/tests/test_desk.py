"""The parent desk's engine (ADR 0145, issue #1062): the outside route files a request by the parent's phone, and the
seven live checks of slice parent-desk pass on a school that keeps the rules. All rows are made up and rolled back."""

import datetime as dt
import os

import pytest

from engine.core import db
from engine.desk import check
from tests import parent_desk_rows as desk

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

KEY = {"X-Engine-Key": "test-engine-key"}


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = desk.a_desk_school(c)
        monkeypatch.setenv("TENANT_SLUG", s["slug"])
        monkeypatch.setenv("ENGINE_KEY", "test-engine-key")
        yield s
        c.rollback()


@pytest.fixture
def client(school):
    from fastapi.testclient import TestClient

    from engine.api import deps
    from engine.api.app import app

    app.dependency_overrides[deps.get_conn] = lambda: school["c"]
    try:
        with TestClient(app) as cl:
            yield cl
    finally:
        app.dependency_overrides.pop(deps.get_conn, None)


def _requests(s):
    return (
        s["c"]
        .execute(
            "select kind, child_id, channel, absent_from, absent_to, parent_id from pii.parent_request where tenant_id = %s",
            (s["tenant"],),
        )
        .fetchall()
    )


def test_a_concern_from_a_known_number_is_filed_from_outside(school, client):
    got = client.post(
        "/desk/requests", json={"kind": "concern", "phone": "9000000201", "text": "Bus time?"}, headers=KEY
    )
    assert got.status_code == 200, got.text
    assert _requests(school) == [
        {
            "kind": "concern",
            "child_id": None,
            "channel": "outside",
            "absent_from": None,
            "absent_to": None,
            "parent_id": school["b"]["parent"],
        }
    ]


def test_an_unknown_number_files_nothing(school, client):
    got = client.post(
        "/desk/requests", json={"kind": "concern", "phone": "9999999999", "text": "Hello"}, headers=KEY
    )
    assert got.status_code == 404
    assert _requests(school) == []


def test_an_absence_names_the_child_and_needs_its_days(school, client):
    ok = {
        "kind": "absence",
        "phone": "9000000102",
        "text": "Wedding",
        "child": " achild ",
        "first_day": "2027-01-04",
        "last_day": "2027-01-05",
    }
    assert client.post("/desk/requests", json=ok, headers=KEY).status_code == 200
    no_days = {**ok, "first_day": None, "last_day": None}
    assert client.post("/desk/requests", json=no_days, headers=KEY).status_code == 422
    rows = _requests(school)
    assert [(r["child_id"], r["absent_from"], r["absent_to"]) for r in rows] == [
        (school["a"]["child"], dt.date(2027, 1, 4), dt.date(2027, 1, 5))
    ]


def test_every_parent_desk_check_passes_on_a_school_that_keeps_the_rules(school):
    a, c = school["a"], school["c"]
    desk.file(school, a["parent"], "absence", a["child"], dates=("2027-01-04", "2027-01-05"))
    answered = desk.file(school, a["parent"], "concern")
    desk.file(school, school["b"]["parent"], "grievance")
    c.execute(
        "update pii.parent_request set answer = 'We will call.', answered_by = 'o@example.test', answered_at = now()"
        " where id = %s",
        (answered,),
    )
    results = {name: check.CHECKS[name](c, school["tenant"]) for name in check.NAMES}
    for name, (ok, line) in results.items():
        assert ok, line
        assert line.startswith(f"PASS {name}:"), line
    assert "3 requests (2 waiting, 1 answered)" in results["one-list"][1]
    assert (
        c.execute(
            "select count(*) as n from pii.parent_request where tenant_id = %s", (school["tenant"],)
        ).fetchone()["n"]
        == 3
    ), "a check left a request behind"
