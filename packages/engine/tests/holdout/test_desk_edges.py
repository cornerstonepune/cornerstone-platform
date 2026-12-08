"""Hidden (#1062): the outside route and the parent-desk checks at their edges (ADR 0147). A door that breaks its rule
is made by replacing its function inside the test's transaction. All rows are made up and rolled back."""

import os

import psycopg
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


def _reads(s):
    return (
        s["c"]
        .execute(
            "select count(*) as n from access_log where tenant_id = %s and action = 'parent_read_child'",
            (s["tenant"],),
        )
        .fetchone()["n"]
    )


def test_a_concern_from_outside_reads_no_child(school, client):
    """`pii.parent_children` logs a read of each child: a concern about no child must not log reads that never
    happened. An absence still reads the family's children to find its child."""
    before = _reads(school)
    got = client.post(
        "/desk/requests", json={"kind": "concern", "phone": "9000000201", "text": "Bus"}, headers=KEY
    )
    assert got.status_code == 200, got.text
    assert _reads(school) == before
    got = client.post("/desk/requests", json={**ABSENCE, "phone": "9000000201"}, headers=KEY)
    assert got.status_code == 200, got.text
    assert _reads(school) > before


def test_absence_dates_counts_the_schools_absences_not_its_own(school):
    c = school["c"]
    ok, line = check.check_absence_dates(c, school["tenant"])
    assert ok and "; 0 absences on record, each with its child and days" in line, line
    c.execute(
        "select pii.file_parent_request(%s, %s, 'absence', 'Ill', '2027-01-04', '2027-01-04', 'outside')",
        (school["a"]["parent"], school["a"]["child"]),
    )
    ok, line = check.check_absence_dates(c, school["tenant"])
    assert ok and "; 1 absences on record, each with its child and days" in line, line


def test_own_family_fails_when_a_parent_reaches_another_familys_child(school):
    school["c"].execute(
        "create or replace function pii.parent_children(p_parent uuid)"
        " returns table (child_id uuid, first_name text, last_name text)"
        " language sql security definer set search_path = pii, public, pg_temp as $$"
        " select pc.child_id, pc.first_name, pc.last_name from pii.child pc"
        " where pc.tenant_id = (select p.tenant_id from public.parent p where p.id = p_parent) $$"
    )
    ok, line = check.check_own_family(school["c"], school["tenant"])
    assert not ok and line.startswith("FAIL own-family:"), line


def test_own_family_fails_when_a_phone_finds_someone_else(school):
    school["c"].execute(
        "create or replace function pii.parent_by_phone(p_tenant uuid, p_phone text) returns uuid"
        " language sql stable security definer set search_path = pii, public, pg_temp as $$"
        " select pp.parent_id from pii.parent pp where pp.tenant_id = p_tenant order by pp.parent_id limit 1 $$"
    )
    ok, line = check.check_own_family(school["c"], school["tenant"])
    assert not ok and line.startswith("FAIL own-family:"), line


def test_a_parent_with_no_phone_is_not_tried(school):
    c = school["c"]
    c.execute("update pii.parent set phone = null where parent_id = %s", (school["a"]["parent"],))
    ok, line = check.check_own_family(c, school["tenant"])
    assert ok, line
    assert "2 parents with a phone, 2 found by it" in line and "0 phones shared" in line, line


def test_chat_linked_counts_only_page_requests_since_the_desk(school):
    a, b = school["a"], school["b"]
    desk.file(school, a["parent"], "concern")
    school["c"].execute(
        "update pii.parent_request set created_at = '2026-12-06 18:29+00' where tenant_id = %s",
        (school["tenant"],),
    )
    school["c"].execute(
        "select pii.file_parent_request(%s, null, 'concern', 'x', null, null, 'outside')", (b["parent"],)
    )
    ok, line = check.check_chat_linked(school["c"], school["tenant"])
    assert ok and line.startswith("PASS chat-linked: 0 requests"), line


def test_a_chat_of_another_school_cannot_be_recorded(school):
    """ADR 0164 item 9 makes the case `chat-linked` once guarded against impossible: the database refuses a chat row
    whose school is not the request's, so the request stays in no chat and the check still fails it."""
    other = (
        school["c"]
        .execute(
            "insert into tenant (slug, name) values (%s, 'F3 other') returning id", (school["slug"] + "-o",)
        )
        .fetchone()["id"]
    )
    req = desk.file(school, school["b"]["parent"], "concern")
    with pytest.raises(psycopg.errors.ForeignKeyViolation), school["c"].transaction():
        desk.chat(school, req, tenant=other)
    ok, line = check.check_chat_linked(school["c"], school["tenant"])
    assert not ok and "1 in no chat" in line, line


def test_routed_does_not_count_a_child_who_has_left(school):
    school["c"].execute("update child set active = false where id = %s", (school["b"]["child"],))
    ok, line = check.check_routed(school["c"], school["tenant"])
    assert ok and line.startswith("PASS routed: 1 active children"), line


def _ticket_classes(s, all_classes: str, class_ids: str) -> None:
    """Replaces `pii.my_ticket_classes()` inside the test's transaction with one whose row is (`all_classes`,
    `class_ids`), two SQL expressions read as the signed-in member of staff."""
    s["c"].execute(
        "create or replace function pii.my_ticket_classes() returns table (all_classes boolean, class_ids uuid[])"
        " language sql stable security definer set search_path = pii, public, pg_temp as $$"
        f" select {all_classes}, {class_ids} $$"
    )


# the real rule (ADR 0147 item 17), as two expressions: a reader holds a listed role today; anyone else their classes
READER = (
    "exists (select 1 from internal.resolve_staff() me"
    " join public.staff_role_grant g on g.tenant_id = me.tenant_id and g.staff_id = me.staff_id"
    " and g.valid_from <= internal.school_day(me.tenant_id, now())"
    " and (g.valid_to is null or g.valid_to > internal.school_day(me.tenant_id, now()))"
    " join public.desk_reader r on r.tenant_id = g.tenant_id and r.role_code = g.role_code)"
)
TAUGHT = f"case when {READER} then '{{}}'::uuid[] else public.my_ids('children', 'class') end"
PASSED = "PASS ticket-readers: 1 readers tried, each sees every class; 2 others tried, each sees only the classes they teach"


def test_ticket_readers_passes_on_the_real_door(school):
    """The coordinator is the one reader; the class educator sees their class; the special educator, whose role reads
    every child elsewhere, teaches no class and sees none."""
    ok, line = check.check_ticket_readers(school["c"], school["tenant"])
    assert (ok, line) == (True, PASSED)


def test_the_stand_in_is_the_real_rule(school):
    _ticket_classes(school, READER, TAUGHT)
    assert check.check_ticket_readers(school["c"], school["tenant"]) == (True, PASSED)


def test_ticket_readers_fails_when_someone_sees_a_class_they_do_not_teach(school):
    _ticket_classes(school, READER, f"({TAUGHT}) || gen_random_uuid()")
    ok, line = check.check_ticket_readers(school["c"], school["tenant"])
    assert not ok and line.startswith("FAIL ticket-readers: 1 readers tried"), line
    assert line.endswith(
        " (0 readers do not see every class; 2 others see a class they do not teach or miss one of theirs)"
    ), line


def test_ticket_readers_fails_when_a_role_that_reads_every_child_sees_every_class(school):
    """The special educator's role reads every child elsewhere: it must still not see every class's chats."""
    _ticket_classes(school, f"{READER} or public.my_reach('children') = 'all'", TAUGHT)
    ok, line = check.check_ticket_readers(school["c"], school["tenant"])
    assert not ok and line.endswith(
        " (0 readers do not see every class; 1 others see a class they do not teach or miss one of theirs)"
    ), line


def test_ticket_readers_fails_when_an_educator_misses_their_class(school):
    _ticket_classes(school, READER, "'{}'::uuid[]")
    ok, line = check.check_ticket_readers(school["c"], school["tenant"])
    assert not ok and line.endswith(
        " (0 readers do not see every class; 1 others see a class they do not teach or miss one of theirs)"
    ), line


def test_ticket_readers_fails_when_a_reader_does_not_see_every_class(school):
    _ticket_classes(school, "false", "public.my_ids('children', 'class')")
    ok, line = check.check_ticket_readers(school["c"], school["tenant"])
    assert not ok and line.startswith("FAIL ticket-readers: 1 readers tried"), line
    assert line.endswith(
        " (1 readers do not see every class; 0 others see a class they do not teach or miss one of theirs)"
    ), line


def test_ticket_readers_fails_when_the_school_lists_no_reader(school):
    school["c"].execute("delete from desk_reader where tenant_id = %s", (school["tenant"],))
    ok, line = check.check_ticket_readers(school["c"], school["tenant"])
    assert not ok and line.startswith("FAIL ticket-readers: 0 readers tried"), line
    assert "3 others tried" in line, line


def test_a_reader_whose_grant_ended_is_no_reader(school):
    school["c"].execute(
        "update staff_role_grant set valid_to = current_date - 1 where tenant_id = %s and role_code = 'coordinator'",
        (school["tenant"],),
    )
    ok, line = check.check_ticket_readers(school["c"], school["tenant"])
    assert not ok and line.startswith("FAIL ticket-readers: 0 readers tried"), line


def test_the_readers_are_the_schools_rows(school):
    """A role becomes a reader by its row in `desk_reader`, and by nothing else."""
    school["c"].execute(
        "insert into desk_reader (tenant_id, role_code) values (%s, 'special_educator')", (school["tenant"],)
    )
    ok, line = check.check_ticket_readers(school["c"], school["tenant"])
    assert ok and line.startswith("PASS ticket-readers: 2 readers tried, each sees every class; 1 others"), (
        line
    )


def test_ticket_readers_passes_with_no_class_educator_to_try(school):
    school["c"].execute("update staff set active = false where id = %s::uuid", (school["entry"]["teacher"],))
    ok, line = check.check_ticket_readers(school["c"], school["tenant"])
    assert ok and line.startswith("PASS ticket-readers: 1 readers tried, each sees every class; 1 others"), (
        line
    )


def test_ticket_readers_writes_nothing_to_the_log(school):
    c = school["c"]
    before = c.execute("select count(*) as n from access_log").fetchone()["n"]
    c.execute(
        "create function public.t1062_no_log() returns trigger language plpgsql as $$"
        " begin raise exception 'ticket-readers wrote to access_log'; end $$"
    )
    c.execute(
        "create trigger no_log before insert on access_log for each row execute function public.t1062_no_log()"
    )
    ok, line = check.check_ticket_readers(c, school["tenant"])
    assert ok, line
    assert c.execute("select count(*) as n from access_log").fetchone()["n"] == before


def test_the_checks_leave_no_log_and_no_request_behind(school):
    c = school["c"]
    desk.enrol(school, school["b"]["child"])
    before = c.execute(
        "select count(*) as n from access_log where tenant_id = %s", (school["tenant"],)
    ).fetchone()["n"]
    for name in check.NAMES:
        assert check.CHECKS[name](c, school["tenant"])[0], name
    after = c.execute(
        "select count(*) as n from access_log where tenant_id = %s", (school["tenant"],)
    ).fetchone()["n"]
    assert (after, _count(school)) == (before, 0)
