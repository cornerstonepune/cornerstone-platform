"""Hidden: the child's first name beside the parent (ADR 0150 item 7), read through the logged door `pii.desk_children`
as the engine reads it (role app_engine). A child of another class, or of no class today, is never named; a phone of no
parent names nobody; each name read is logged; the website has no door to it. All rows are made up and rolled back."""

import os

import psycopg
import pytest
from fastapi.testclient import TestClient

from engine.api.app import app
from engine.api.routes import desk
from engine.core import db
from tests import parent_desk_rows as rows
from tests.test_desk_inbox import T0, FakeChat, conv, msg

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

K2F, K2G = "class-k2-f", "class-k2-g"
LOGGED = (
    "select count(*) as n from access_log where tenant_id = %s and actor = 'desk inbox' and action = 'desk_child'"
    " and child_id = %s"
)


@pytest.fixture
def school():
    with db.connect() as c:
        s = rows.a_desk_school(c)
        t, a = s["tenant"], s["a"]
        f = c.execute("select id from school_class where tenant_id = %s and section = 'F'", (t,)).fetchone()[
            "id"
        ]
        g = c.execute(
            "insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section)"
            " select tenant_id, campus_id, academic_year_id, 'K2', 'G' from school_class where id = %s returning id",
            (f,),
        ).fetchone()["id"]
        # A's second child, Tara, sits in K2 G today; a third, Mira, left K2 G last month
        for name, to_date in (("Tara", None), ("Mira", "current_date - 30")):
            kid = c.execute(
                "insert into child (tenant_id, band, active) values (%s, 'K2', true) returning id", (t,)
            ).fetchone()["id"]
            c.execute(
                "insert into pii.child (tenant_id, child_id, first_name, last_name) values (%s, %s, %s, 'Testfamily')",
                (t, kid, name),
            )
            c.execute(
                "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)",
                (kid, t, a["family"]),
            )
            c.execute(
                "insert into enrolment (tenant_id, child_id, class_id, roll_no, from_date, to_date, recorded_by)"
                f" values (%s, %s, %s, '2', current_date - 60, {to_date or 'null'}, 'f3 desk')",
                (t, kid, g),
            )
            s[name] = kid
        s["f"], s["g"] = f, g
        yield s
        c.rollback()


def _as_engine(s, work):
    c = s["c"]
    with c.transaction(force_rollback=True):
        c.execute("set local role app_engine")
        return work(c)


def test_a_child_of_another_class_is_not_named(school):
    t = school["tenant"]
    got = _as_engine(school, lambda c: desk.first_names(c, t, "9000000101", [K2F]))
    assert got == ["AChild"]
    got = _as_engine(school, lambda c: desk.first_names(c, t, "9000000102", [K2G]))
    assert got == ["Tara"]  # the other parent of the same family; Mira left K2 G: not named
    assert _as_engine(school, lambda c: desk.first_names(c, t, "9000000101", [])) == []
    # family B's child is in no class today: not named even for "every class"
    assert _as_engine(school, lambda c: desk.first_names(c, t, "9000000201", None)) == []
    both = _as_engine(school, lambda c: desk.first_names(c, t, "9000000101", None))
    assert sorted(both) == ["AChild", "Tara"]


def test_a_phone_of_no_parent_names_nobody_and_logs_nothing(school):
    t = school["tenant"]

    def ask(c):
        before = c.execute("select count(*) as n from access_log where tenant_id = %s", (t,)).fetchone()["n"]
        got = desk.first_names(c, t, "9999999999", [K2F, K2G])
        after = c.execute("select count(*) as n from access_log where tenant_id = %s", (t,)).fetchone()["n"]
        return got, after - before

    c = school["c"]
    with c.transaction(force_rollback=True):
        assert ask(c) == ([], 0)


def test_each_name_read_is_logged_as_the_desk_inbox(school):
    t, c = school["tenant"], school["c"]
    with c.transaction(force_rollback=True):
        c.execute("set local role app_engine")
        desk.first_names(c, t, "9000000101", None)
        c.execute("reset role")
        assert c.execute(LOGGED, (t, school["a"]["child"])).fetchone()["n"] == 1
        assert c.execute(LOGGED, (t, school["Tara"])).fetchone()["n"] == 1
        assert c.execute(LOGGED, (t, school["Mira"])).fetchone()["n"] == 0  # not named, not logged


def test_only_the_engine_may_open_the_door(school):
    c = school["c"]
    sig = "pii.desk_children(uuid, text, uuid[])"
    can = c.execute(
        "select has_function_privilege('app_web', %s, 'execute') as web,"
        " has_function_privilege('app_engine', %s, 'execute') as engine",
        (sig, sig),
    ).fetchone()
    assert (can["web"], can["engine"]) == (False, True)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        rows.as_web(
            school,
            "teacher",
            "select first_name from pii.desk_children(%s, '9000000101', array[%s]::uuid[])",
            (school["tenant"], school["f"]),
        )


def test_the_queue_names_the_child_of_the_callers_class_through_the_door(school, monkeypatch):
    """The route with the real door behind `get_kids`: K2 F's educator is told Arjun's sibling in K2 G by no row."""
    t, c = school["tenant"], school["c"]
    chats = FakeChat(
        [
            conv(
                71, [K2F], "open", msg(1, 0, "About my son", T0 - 60), name="Made Up", phone="+91 90000 00101"
            ),
            conv(
                72,
                [K2G],
                "open",
                msg(2, 0, "About my daughter", T0 - 30),
                name="Made Up",
                phone="+919000000101",
            ),
        ]
    )
    monkeypatch.setenv("ENGINE_KEY", "k")
    app.dependency_overrides[desk.get_chat] = lambda: chats
    app.dependency_overrides[desk.get_kids] = lambda: (
        lambda phone, labels: desk.first_names(c, t, phone, labels)
    )
    try:
        got = TestClient(app).get(f"/desk/chats?labels={K2F}&show=all", headers={"X-Engine-Key": "k"})
    finally:
        app.dependency_overrides.clear()
    assert got.status_code == 200
    assert [(r["id"], r["child"]) for r in got.json()] == [(71, "AChild")]
    assert "9000000101" not in got.text and "Tara" not in got.text
