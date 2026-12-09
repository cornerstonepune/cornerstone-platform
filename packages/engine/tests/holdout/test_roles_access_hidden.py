"""Roles and access (SO-roles, ADR 0174): the rules the database holds. Hidden: access (who reads what, who may change
a role) and the database's own refusals. Every person is made up; rolled back."""

import os
from datetime import timedelta

import psycopg
import pytest

from engine.core import db
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _staff(c, s, role="educator"):
    return c.execute(
        "insert into staff (tenant_id, campus_id, role_code) values (%s, %s, %s) returning id",
        (s["tenant"], s["gurukul"], role),
    ).fetchone()["id"]


def _grant(c, s, staff, role, klass=None):
    # a database the browser tests have used gives a coordinator their grant itself (tests/access-fixture.sql)
    c.execute(
        "insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, valid_from, granted_by)"
        " select %s, %s, %s, %s, %s, 'a test' where not exists (select from staff_role_grant g where g.staff_id = %s"
        " and g.role_code = %s and g.school_class_id is not distinct from %s and g.valid_to is null)",
        (s["tenant"], staff, role, klass, s["today"] - timedelta(days=30), staff, role, klass),
    )


def _as(c, staff):
    c.execute("select set_config('app.staff_id', %s, true)", (str(staff),))


def _rights(c, staff):
    _as(c, staff)
    return set(c.execute("select public.my_rights() as r").fetchone()["r"])


def _reach(c, staff, kind):
    _as(c, staff)
    return c.execute("select public.my_reach(%s) as r", (kind,)).fetchone()["r"]


def _role(c, s, code):
    return c.execute(
        "select label, rights, reach, access_group from role where tenant_id = %s and code = %s",
        (s["tenant"], code),
    ).fetchone()


def _save(c, role, rights, reach=None, reason=None, label=None):
    c.execute(
        "select role_save(%s, %s, %s, %s, %s)",
        (role, label, list(rights), psycopg.types.json.Jsonb(reach or {}), reason),
    )


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["today"] = c.execute("select internal.school_day(%s, now()) as d", (s["tenant"],)).fetchone()["d"]
        s["k2"] = c.execute(
            "insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section, label)"
            " values (%s, %s, %s, 'K2', 'A', 'K2-R') returning id",
            (s["tenant"], s["gurukul"], s["year"]),
        ).fetchone()["id"]
        s["asha"] = _staff(c, s, "coordinator")  # a coordinator, with the grant
        _grant(c, s, s["asha"], "coordinator")
        s["bina"] = _staff(c, s)  # a class educator of K2-R
        _grant(c, s, s["bina"], "class_teacher", s["k2"])
        s["karthik"] = _staff(c, s, "office")
        _grant(c, s, s["karthik"], "office")
        yield c, s
        c.rollback()


TEACHING = {"today", "register", "tickets", "timetable", "children", "assessments", "curriculum"}
OFFICE = {"fees", "care", "receipts", "families"}


def test_the_seeded_rights_are_what_the_menu_gave_each_role(school):
    c, s = school
    asha, bina, karthik = (_rights(c, s[k]) for k in ("asha", "bina", "karthik"))
    assert TEACHING | OFFICE | {"leave", "money", "stock", "setup", "roles"} <= asha
    assert TEACHING | {"leave", "money", "stock"} <= bina
    assert not (OFFICE | {"setup", "roles"}) & bina
    assert OFFICE | {"register", "children", "leave", "money"} <= karthik
    assert not {"assessments", "curriculum", "tickets", "setup", "roles"} & karthik


def test_a_person_gets_every_right_of_every_role_they_hold(school):
    c, s = school
    _grant(c, s, s["bina"], "office")
    assert TEACHING | OFFICE <= _rights(c, s["bina"])


def test_nobody_signed_in_holds_no_right(school):
    c, _ = school
    c.execute("select set_config('app.staff_id', '', true)")
    assert c.execute("select public.my_rights() as r").fetchone()["r"] == []


def test_the_office_reads_children_and_fees_but_no_childs_work(school):
    c, s = school
    for kind in ("children", "enrolment", "staff"):
        assert _reach(c, s["karthik"], kind) == "all", kind
    for kind in ("papers", "answers", "notes", "learning", "reports"):
        assert _reach(c, s["karthik"], kind) == "none", kind


def test_a_roles_own_reach_narrows_what_the_database_lets_it_read(school):
    c, s = school
    assert _reach(c, s["bina"], "notes") == "own"
    _as(c, s["asha"])
    _save(c, "class_teacher", _role(c, s, "class_teacher")["rights"], {"notes": "none"}, "no notes for now")
    assert _reach(c, s["bina"], "notes") == "none"
    _as(c, s["bina"])
    assert c.execute("select public.my_ids('notes', 'class') as ids").fetchone()["ids"] == []
    assert _reach(c, s["bina"], "children") == "own"  # the other kinds keep the group's row


def test_only_someone_with_roles_and_access_changes_a_role(school):
    c, s = school
    _as(c, s["bina"])
    with pytest.raises(psycopg.errors.RaiseException, match="only someone who may change roles"):
        _save(c, "class_teacher", ["today"])


def test_a_sensitive_right_turned_on_says_why(school):
    c, s = school
    _as(c, s["asha"])
    rights = list(_role(c, s, "class_teacher")["rights"]) + ["fees"]
    with pytest.raises(psycopg.errors.RaiseException, match="says why"), c.transaction():
        _save(c, "class_teacher", rights)
    _save(c, "class_teacher", rights, reason="class educators collect fees on trips")
    assert "fees" in _rights(c, s["bina"])


def test_an_unknown_right_or_reach_is_refused(school):
    c, s = school
    _as(c, s["asha"])
    with pytest.raises(psycopg.errors.RaiseException, match="unknown right"), c.transaction():
        _save(c, "office", ["fees", "launch_rockets"])
    with pytest.raises(psycopg.errors.CheckViolation):
        _save(c, "office", ["fees"], {"papers": "some"})


def test_nobody_is_left_unable_to_change_roles(school):
    c, s = school
    _as(c, s["asha"])
    for code in ("founder", "coordinator"):
        rights = [r for r in _role(c, s, code)["rights"] if r != "roles"]
        if code == "founder":
            _save(c, code, rights)  # nobody holds founder here: allowed
        else:
            with pytest.raises(psycopg.errors.RaiseException, match="nobody would be left"):
                _save(c, code, rights)


def test_every_change_is_logged_with_who_and_why(school):
    c, s = school
    _as(c, s["asha"])
    before = list(_role(c, s, "office")["rights"])
    _save(
        c,
        "office",
        before + ["tickets"],
        _role(c, s, "office")["reach"],
        "Karthik answers fee questions",
        "Front office",
    )
    log = c.execute(
        "select before, after, staff_id, reason from change_log where tenant_id = %s and table_name = 'role'"
        " and row_id = 'office' order by at desc limit 1",
        (s["tenant"],),
    ).fetchone()
    assert sorted(log["before"]["rights"]) == sorted(before)
    assert "tickets" in log["after"]["rights"] and log["after"]["label"] == "Front office"
    assert log["staff_id"] == s["asha"] and log["reason"] == "Karthik answers fee questions"
    with pytest.raises(psycopg.Error):
        c.execute(
            "update change_log set reason = 'edited' where tenant_id = %s and table_name = 'role'",
            (s["tenant"],),
        )


def test_a_new_role_is_copied_without_roles_and_access(school):
    c, s = school
    _as(c, s["asha"])
    code = c.execute("select role_add('Front desk', 'coordinator', 'reception') as code").fetchone()["code"]
    new = _role(c, s, code)
    assert code == "front_desk" and new["label"] == "Front desk"
    assert "roles" not in new["rights"] and "fees" in new["rights"]
    with pytest.raises(psycopg.errors.RaiseException, match="already a role"):
        c.execute("select role_add('Front Desk', 'office', 'again')")


def test_a_person_is_given_a_school_wide_role_and_loses_it(school):
    c, s = school
    _as(c, s["asha"])
    with pytest.raises(psycopg.errors.RaiseException, match="says why"), c.transaction():
        c.execute("select role_give(%s, 'office', null)", (s["bina"],))
    c.execute("select role_give(%s, 'office', 'helps with fees on Fridays')", (s["bina"],))
    assert OFFICE <= _rights(c, s["bina"]) and _reach(c, s["bina"], "staff") == "all"
    _as(c, s["asha"])
    c.execute("select role_end(%s, 'office', 'back to teaching only')", (s["bina"],))
    assert not OFFICE & _rights(c, s["bina"])
    _as(c, s["asha"])
    ops = [
        r["op"]
        for r in c.execute(
            "select op from change_log where tenant_id = %s and table_name = 'staff_role_grant' order by at",
            (s["tenant"],),
        ).fetchall()
    ]
    assert ops == ["insert", "end"]


def test_a_class_role_or_a_main_role_is_changed_on_staff_and_classes(school):
    c, s = school
    _as(c, s["asha"])
    with pytest.raises(psycopg.errors.RaiseException, match="Staff and classes"), c.transaction():
        c.execute("select role_give(%s, 'class_teacher', 'x')", (s["karthik"],))
    with pytest.raises(psycopg.errors.RaiseException, match="main role"):
        c.execute("select role_end(%s, 'office', 'x')", (s["karthik"],))


def test_the_last_person_who_can_change_roles_keeps_it(school):
    c, s = school
    _as(c, s["bina"])
    with (
        pytest.raises(psycopg.errors.RaiseException, match="only someone who may change roles"),
        c.transaction(),
    ):
        c.execute("select role_give(%s, 'coordinator', 'me')", (s["bina"],))
    # asha holds coordinator by her staff row too, so ending her grant leaves her able: refused as her main role
    _as(c, s["asha"])
    with pytest.raises(psycopg.errors.RaiseException, match="main role"):
        c.execute("select role_end(%s, 'coordinator', 'x')", (s["asha"],))


def test_nobody_widens_their_own_role_or_gives_themselves_one(school):
    c, s = school
    _as(c, s["asha"])
    rights = list(_role(c, s, "coordinator")["rights"])
    _save(c, "coordinator", [r for r in rights if r != "stock"], {}, "narrower is fine")
    with pytest.raises(psycopg.errors.RaiseException, match="someone else"), c.transaction():
        _save(c, "coordinator", rights, {}, "wider: stock back on")
    with pytest.raises(psycopg.errors.RaiseException, match="someone else"), c.transaction():
        c.execute("select role_give(%s, 'office', 'mine')", (s["asha"],))


def test_their_classes_is_only_for_class_roles_and_roles_only_for_school_wide(school):
    c, s = school
    _as(c, s["asha"])
    with pytest.raises(psycopg.errors.RaiseException, match="class role"), c.transaction():
        _save(c, "office", list(_role(c, s, "office")["rights"]), {"children": "own"}, "x")
    with pytest.raises(psycopg.errors.RaiseException, match="school-wide role"), c.transaction():
        _save(c, "class_teacher", list(_role(c, s, "class_teacher")["rights"]) + ["roles"], {}, "x")
    with pytest.raises(psycopg.errors.RaiseException, match="no such role"):
        c.execute("select role_add('Ghost', 'nobody_has_this', 'x')")


def test_an_owner_manages_every_role_including_their_own(school):
    c, s = school
    nimi = _staff(c, s, "coordinator")
    _grant(c, s, nimi, "owner")
    assert {"roles", "setup", "fees", "assessments"} <= _rights(c, nimi)
    _as(c, nimi)
    owner = list(_role(c, s, "owner")["rights"])
    _save(c, "owner", [r for r in owner if r != "stock"], {}, "owners keep no store")
    _save(c, "owner", owner, {}, "back again")  # an owner widens their own role
    coord = list(_role(c, s, "coordinator")["rights"])
    _save(c, "coordinator", [r for r in coord if r != "stock"], {}, "x")
    _save(c, "coordinator", coord, {}, "an owner widens a role they also hold")
    c.execute("select role_give(%s, 'owner', 'second founder')", (s["asha"],))
    assert "roles" in _rights(c, s["asha"])
    with pytest.raises(psycopg.errors.RaiseException, match="always keeps"):
        _save(c, "owner", [r for r in owner if r != "roles"], {}, "x")


def test_only_an_owner_touches_the_owner_role(school):
    c, s = school
    _as(c, s["asha"])  # a coordinator: may change roles, not the Owner role
    with pytest.raises(psycopg.errors.RaiseException, match="only an owner"), c.transaction():
        _save(c, "owner", list(_role(c, s, "owner")["rights"]), {}, "x")
    with pytest.raises(psycopg.errors.RaiseException, match="only an owner"):
        c.execute("select role_give(%s, 'owner', 'x')", (s["bina"],))
