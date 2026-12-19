"""A ticket type's `seen_by` roles (ADR 0238): a holder of one by a grant today sees, changes and is alerted for every
ticket of that type, whatever its class, and nothing else. Seeded: Admissions → ops (Nimish, 15 Dec 2026: the office,
Lakshmi, sees Admissions tickets). Every person and row is made up and rolled back."""

import os

import pytest

from engine.core import db
from tests import rows
from tests import ticket_rows as tr

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
KEY_P = "B" + "x" * 86
KEY_A = "a" * 22


@pytest.fixture
def school():
    with db.connect() as c:
        s = tr.a_ticket_school(c)
        s["entry"]["ops"] = rows.a_person(
            c, f"ops-{s['slug']}@example.test", "Made Up", "educator", tenant=s["tenant"]
        )["ask_as"]
        c.execute(
            "insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)"
            " values (%s, %s, 'ops', current_date - 30, 'tickets test')",
            (s["tenant"], s["entry"]["ops"]),
        )
        yield s
        c.rollback()


def a_ticket(s, conversation, label, type_code):
    return s["c"].execute(
        "insert into ticket (tenant_id, source, conversation, class_label, type_code, level, reply_due)"
        " values (%s, 'whatsapp', %s, %s, %s, 2, now() + interval '1 day') returning id",
        (s["tenant"], conversation, label, type_code),
    ).fetchone()["id"]  # fmt: skip


def test_a_new_school_seeds_admissions_seen_by_ops(school):
    s = school
    seen = {
        r["code"]: r["seen_by"]
        for r in s["c"]
        .execute("select code, seen_by from ticket_type where tenant_id = %s", (s["tenant"],))
        .fetchall()
    }
    assert seen["admissions"] == ["ops"]
    office = {"admissions", "daycare", "transport", "uniform"}  # ADR 0263: the office's services
    assert all(seen[k] == ["ops"] for k in office)
    assert seen["fees"] == ["founder", "owner"]  # fees stay with the founders (Nimish, 14 Dec 2026)
    assert all(v == [] for k, v in seen.items() if k not in office | {"fees"})


def test_ops_sees_and_changes_every_admissions_ticket_and_nothing_else(school):
    s = school
    newcomer = a_ticket(s, 7101, None, "admissions")
    sibling = a_ticket(s, 7102, "class-k2-f", "admissions")
    absence = a_ticket(s, 7103, "class-k2-f", "absence")
    unsorted = a_ticket(s, 7104, None, None)
    ids = {r["id"] for r in tr.as_staff(s, "ops", "select id from public.my_tickets()")}
    assert ids == {newcomer, sibling}
    assert tr.as_staff(s, "teacher", "select id from public.my_tickets() where id = %s", (newcomer,)) == []
    tr.as_staff(s, "ops", "select public.ticket_set_level(%s, 3, 'Lakshmi (office)', null)", (newcomer,))
    assert s["c"].execute("select level from ticket where id = %s", (newcomer,)).fetchone()["level"] == 3
    assert tr.as_staff(s, "ops", "select * from public.ticket_story(%s)", (absence,)) == []
    assert unsorted not in ids


def test_a_grant_that_ended_sees_nothing(school):
    s = school
    a_ticket(s, 7101, None, "admissions")
    s["c"].execute(
        "update staff_role_grant set valid_to = current_date - 1 where staff_id = %s and role_code = 'ops'",
        (s["entry"]["ops"],),
    )
    assert tr.as_staff(s, "ops", "select id from public.my_tickets()") == []


def test_an_admissions_ticket_alerts_ops_and_an_absence_does_not(school):
    s, c = school, school["c"]
    tr.as_staff(
        s,
        "ops",
        "select public.push_subscribe(%s, %s, %s)",
        (f"https://push.example.test/{s['slug']}/ops", KEY_P, KEY_A),
    )
    targets = lambda t: {  # noqa: E731
        r["endpoint"].rsplit("/", 1)[1]
        for r in c.execute(
            "select endpoint from public.ticket_push_targets(%s, %s)", (s["tenant"], t)
        ).fetchall()
    }
    assert "ops" in targets(a_ticket(s, 7101, None, "admissions"))
    assert "ops" in targets(a_ticket(s, 7102, "class-k2-f", "admissions"))
    assert "ops" not in targets(a_ticket(s, 7103, "class-k2-f", "absence"))
