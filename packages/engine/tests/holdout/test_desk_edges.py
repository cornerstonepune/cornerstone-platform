"""Hidden (#1062): the outside route and the parent-desk checks at their edges. All rows are made up and rolled back."""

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


def _count(s):
    return (
        s["c"]
        .execute("select count(*) as n from pii.parent_request where tenant_id = %s", (s["tenant"],))
        .fetchone()["n"]
    )


ABSENCE = {"kind": "absence", "text": "Ill", "first_day": "2027-01-04", "last_day": "2027-01-04"}


def test_a_child_of_another_family_is_never_named_from_outside(school, client):
    got = client.post(
        "/desk/requests", json={**ABSENCE, "phone": "9000000101", "child": "BChild"}, headers=KEY
    )
    assert got.status_code == 422
    assert _count(school) == 0


def test_two_children_of_one_first_name_are_never_guessed(school, client):
    c, a = school["c"], school["a"]
    twin = c.execute(
        "insert into child (tenant_id, band, active) values (%s, 'K2', true) returning id",
        (school["tenant"],),
    ).fetchone()["id"]
    c.execute(
        "insert into pii.child (tenant_id, child_id, first_name, last_name) values (%s, %s, 'AChild', 'Other')",
        (school["tenant"], twin),
    )
    c.execute(
        "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)",
        (twin, school["tenant"], a["family"]),
    )
    got = client.post(
        "/desk/requests", json={**ABSENCE, "phone": "9000000101", "child": "AChild"}, headers=KEY
    )
    assert got.status_code == 422
    got = client.post("/desk/requests", json={**ABSENCE, "phone": "9000000101"}, headers=KEY)
    assert got.status_code == 422
    assert _count(school) == 0


def test_an_absence_with_no_name_is_the_only_childs(school, client):
    got = client.post("/desk/requests", json={**ABSENCE, "phone": "9000000201"}, headers=KEY)
    assert got.status_code == 200, got.text
    child = (
        school["c"]
        .execute("select child_id from pii.parent_request where tenant_id = %s", (school["tenant"],))
        .fetchone()["child_id"]
    )
    assert child == school["b"]["child"]


def test_without_the_engine_key_nothing_is_filed(school, client):
    got = client.post("/desk/requests", json={"kind": "concern", "phone": "9000000201", "text": "Hi"})
    assert got.status_code == 401
    assert _count(school) == 0


def test_a_bad_kind_or_empty_words_file_nothing(school, client):
    for body in (
        {"kind": "complaint", "phone": "9000000201", "text": "Hi"},
        {"kind": "concern", "phone": "9000000201", "text": "   "},
    ):
        assert client.post("/desk/requests", json=body, headers=KEY).status_code == 422
    assert _count(school) == 0


def test_one_list_fails_on_a_request_about_another_familys_child(school):
    c, a, b = school["c"], school["a"], school["b"]
    c.execute(
        "insert into pii.parent_request (tenant_id, family_id, parent_id, child_id, kind, body, channel)"
        " values (%s, %s, %s, %s, 'concern', 'x', 'page')",
        (school["tenant"], a["family"], a["parent"], b["child"]),
    )
    ok, line = check.check_one_list(c, school["tenant"])
    assert not ok and line.startswith("FAIL one-list:"), line


def test_grievance_readers_fails_when_an_educator_may_read_them(school):
    c = school["c"]
    c.execute(
        "insert into parent_request_reader (tenant_id, kind, role_code) values (%s, 'grievance', 'class_teacher')",
        (school["tenant"],),
    )
    ok, line = check.check_grievance_readers(c, school["tenant"])
    assert not ok and line.startswith("FAIL grievance-readers:"), line


def test_grievance_readers_fails_when_none_is_named(school):
    c = school["c"]
    c.execute("delete from parent_request_reader where tenant_id = %s", (school["tenant"],))
    ok, line = check.check_grievance_readers(c, school["tenant"])
    assert not ok, line


def test_the_checks_leave_no_log_and_no_request_behind(school):
    c = school["c"]
    before = c.execute(
        "select count(*) as n from access_log where tenant_id = %s", (school["tenant"],)
    ).fetchone()["n"]
    for name in check.NAMES:
        assert check.CHECKS[name](c, school["tenant"])[0], name
    after = c.execute(
        "select count(*) as n from access_log where tenant_id = %s", (school["tenant"],)
    ).fetchone()["n"]
    assert (after, _count(school)) == (before, 0)
