"""Rows the fee account's tests build for themselves (School-OS F2, ADR 0144): a school of its own (its 2027-28 fee plan
is seeded when the school is made), its 2027-28 school year, and made-up families and children with a programme for
that year. Every person is made up; the caller's transaction is rolled back."""

import uuid
from datetime import date

import pytest

from engine.core import db

YEAR = "2027-28"


def a_fee_school(conn: db.Conn, monkeypatch: pytest.MonkeyPatch) -> dict:
    """→ {tenant, year, plan, gurukul, neev}: a new school, made the school the engine works for (TENANT_SLUG)."""
    slug = f"f2-{uuid.uuid4().hex[:8]}"
    t = conn.execute(
        "insert into tenant (slug, name) values (%s, 'F2 fees') returning id", (slug,)
    ).fetchone()["id"]
    monkeypatch.setenv("TENANT_SLUG", slug)
    year = conn.execute(
        "insert into academic_year (tenant_id, label, starts_on, ends_on) values (%s, %s, '2027-04-01', '2028-03-31')"
        " returning id",
        (t, YEAR),
    ).fetchone()["id"]
    plan = conn.execute(
        "select id from fee_plan where tenant_id = %s and year_label = %s", (t, YEAR)
    ).fetchone()["id"]
    campus = {
        r["name"]: r["id"]
        for r in conn.execute("select id, name from campus where tenant_id = %s", (t,)).fetchall()
    }
    return {"tenant": t, "year": year, "plan": plan, "gurukul": campus["Gurukul"], "neev": campus["Neev"]}


def a_family(conn: db.Conn, school: dict) -> str:
    return conn.execute(
        "insert into family (tenant_id) values (%s) returning id", (school["tenant"],)
    ).fetchone()["id"]


def a_child(
    conn: db.Conn,
    school: dict,
    family: str | None,
    grade: str,
    *,
    intake: str = "continuing",
    joined_on: date | None = None,
    birthday: date | None = None,
    first: str = "Made",
) -> str:
    """A child with a 2027-28 programme at Gurukul (Neev for Playgroup), in `family` when one is given."""
    t = school["tenant"]
    kid = conn.execute(
        "insert into child (tenant_id, band, active) values (%s, %s, true) returning id", (t, grade)
    ).fetchone()["id"]
    conn.execute(
        "insert into pii.child (tenant_id, child_id, first_name, last_name, birthday) values (%s, %s, %s, 'Up', %s)",
        (t, kid, first, birthday),
    )
    if family:
        conn.execute(
            "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)", (kid, t, family)
        )
    conn.execute(
        "insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, joined_on, intake,"
        " set_by, recorded_by) values (%s, %s, %s, %s, %s, %s, %s, 'rule', 'a test')",
        (
            t,
            kid,
            school["year"],
            grade,
            school["neev"] if grade == "PG" else school["gurukul"],
            joined_on,
            intake,
        ),
    )
    return kid


def a_payment(
    conn: db.Conn, school: dict, family: str, amount, paid_on: date, route: str = "transfer", ref: str = "UTR"
):
    return conn.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, recorded_by)"
        " values (%s, %s, %s, %s, %s, %s, 'a test') returning id",
        (school["tenant"], family, amount, paid_on, route, ref),
    ).fetchone()["id"]


def lines(conn: db.Conn, child: str) -> list[dict]:
    """A child's fee_charge rows: (kind, label, amount, due_on, instalment_seq, one_time_code, benefit). One run's rows
    share a created_at, so they read in a fixed order: by due date, a benefit after the line it follows, then amount."""
    return conn.execute(
        "select kind, label, amount, due_on, instalment_seq, one_time_code, benefit from fee_charge"
        " where child_id = %s order by created_at, due_on, kind = 'benefit', amount, id",
        (child,),
    ).fetchall()
