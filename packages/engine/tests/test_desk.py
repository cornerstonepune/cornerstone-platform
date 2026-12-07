"""The parent desk's engine (ADRs 0145, 0147, issue #1062): the outside route files a request by the parent's phone, and
the seven live checks of slice parent-desk pass on a school that keeps the rules, leaving nothing behind. All rows are
made up and rolled back."""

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


def _count(s, table, where="tenant_id = %s"):
    return s["c"].execute(f"select count(*) as n from {table} where {where}", (s["tenant"],)).fetchone()["n"]


def test_every_parent_desk_check_passes_on_a_school_that_keeps_the_rules(school):
    a, b, c = school["a"], school["b"], school["c"]
    desk.enrol(school, b["child"])  # every child has a class to route by
    sent = [
        desk.file(school, a["parent"], "absence", a["child"], dates=("2027-01-04", "2027-01-05")),
        desk.file(school, a["parent"], "concern"),
        desk.file(school, b["parent"], "grievance"),
    ]
    for n, request in enumerate(sent, start=1):
        desk.chat(school, request, conversation=n)
    logged = _count(school, "access_log")
    results = {name: check.CHECKS[name](c, school["tenant"]) for name in check.NAMES}
    for name, (ok, line) in results.items():
        assert ok, line
        assert line.startswith(f"PASS {name}:"), line
    assert "3 parents with a phone, 3 found by it" in results["own-family"][1]
    assert "3 requests sent from the page" in results["chat-linked"][1]
    assert "2 active children of families with a parent" in results["routed"][1]
    assert "1 class educators tried" in results["ticket-readers"][1]
    assert "each sees only their own classes' chats" in results["ticket-readers"][1]
    assert "2 with the whole school's reach see every class" in results["ticket-readers"][1]
    assert _count(school, "pii.parent_request") == 3, "a check left a request behind"
    assert _count(school, "access_log") == logged, "a check left a read in the log"


def test_a_page_request_in_no_chat_fails_chat_linked(school):
    desk.file(school, school["b"]["parent"], "concern")
    ok, line = check.check_chat_linked(school["c"], school["tenant"])
    assert not ok and line.startswith("FAIL chat-linked:"), line
    assert "1 in no chat" in line, line


def test_a_child_with_no_class_fails_routed(school):
    ok, line = check.check_routed(school["c"], school["tenant"])  # B's child is in no class
    assert not ok and line.startswith("FAIL routed:"), line
    assert "1 with no class" in line, line
