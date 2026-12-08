"""The office's sign-in link door (ADR 0175): only a parent of that school with a phone the school still gives back,
the hash only, 48 hours, who made it; the bot's links stay 10 minutes. Hidden: access. Made up; rolled back."""

import hashlib
import os

import psycopg
import pytest

from engine.core import db
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["family"] = fee_rows.a_family(c, s)
        yield c, s
        c.rollback()


def a_parent(c, s, phone):
    p = c.execute(
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
        (s["tenant"], s["family"]),
    ).fetchone()["id"]
    c.execute(
        "insert into pii.parent (tenant_id, parent_id, first_name, last_name, phone) values (%s, %s, 'Made', 'Up', %s)",
        (s["tenant"], p, phone),
    )
    return p


def door(c, tenant, parent, token="t" * 43):
    h = hashlib.sha256(token.encode()).hexdigest()
    c.execute("select pii.office_wa_link(%s, %s, %s, 'office@school.test')", (tenant, parent, h))
    return h


def test_a_link_for_a_parent_with_a_phone_lasts_48_hours_and_names_its_maker(school):
    c, s = school
    p = a_parent(c, s, "9876500001")
    h = door(c, s["tenant"], p)
    row = c.execute(
        "select parent_id, made_by, extract(epoch from expires_at - created_at)::int as secs, used_at"
        " from parent_wa_link where token_hash = %s",
        (h,),
    ).fetchone()
    assert row == {"parent_id": p, "made_by": "office@school.test", "secs": 48 * 3600, "used_at": None}
    opened = c.execute("select parent_id from pii.open_wa_link(%s)", (h,)).fetchone()
    assert opened["parent_id"] == p
    assert c.execute("select parent_id from pii.open_wa_link(%s)", (h,)).fetchone() is None


def test_no_phone_or_another_school_is_refused(school, monkeypatch):
    c, s = school
    nophone = a_parent(c, s, None)
    with pytest.raises(psycopg.errors.RaiseException):
        with c.transaction():
            door(c, s["tenant"], nophone)
    other = fee_rows.a_fee_school(c, monkeypatch)
    p = a_parent(c, s, "9876500002")
    with pytest.raises(psycopg.errors.RaiseException):
        with c.transaction():
            door(c, other["tenant"], p)
    assert (
        c.execute(
            "select count(*) as n from parent_wa_link where parent_id in (%s, %s)", (nophone, p)
        ).fetchone()["n"]
        == 0
    )


def test_no_link_lasts_more_than_48_hours(school):
    c, s = school
    p = a_parent(c, s, "9876500003")
    with pytest.raises(psycopg.errors.CheckViolation):
        with c.transaction():
            c.execute(
                "insert into parent_wa_link (tenant_id, parent_id, token_hash, expires_at)"
                " values (%s, %s, %s, now() + interval '49 hours')",
                (s["tenant"], p, "x" * 64),
            )
