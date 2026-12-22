"""ADR 0280: from a month on, daycare is booked at one campus whoever writes it; the migration moves what already stands with
its days, fee and due date unchanged; the office reads a claim's screenshot. Every person is made up; rolled back."""

import json
import os
from datetime import date
from pathlib import Path

import pytest

from engine.core import db
from engine.fees import claim_files
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

MIGRATION = Path(__file__).parents[3] / "supabase/migrations/20270529090000_care_campus.sql"
DEC, JAN, FEB = date(2026, 12, 1), date(2027, 1, 1), date(2027, 2, 1)
WEEK = [{"weekday": d, "starts_at": "13:00", "ends_at": "16:00"} for d in (1, 3, 5)]


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        c.execute(
            "insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,"
            " late_fee_per_day, referral_amount, switching_months, match_days, rules)"
            " values (%s, 'campus test', '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied')",
            (s["tenant"],),
        )
        s["other"] = s["gurukul"]
        s["family"] = fee_rows.a_family(c, s)
        s["kid"] = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2022, 8, 3))
        s["second"] = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2021, 8, 3))
        yield c, s
        c.rollback()


def book(c, s, kid, month, week=WEEK):
    return c.execute(
        "select care_book(%s, %s, %s, %s, %s::jsonb, 'a test', true) as id",
        (s["tenant"], kid, s["other"], month, json.dumps(week)),
    ).fetchone()["id"]


def standing(c, kid, month):
    return c.execute(
        "select k.campus_id, k.version, k.fee, f.amount, f.due_on, (select count(*) from care_booking_slot x where x.booking_id = k.id)"
        " as days, (select min(from_on) from care_booking_slot x where x.booking_id = k.id) as from_on"
        " from care_booking k join fee_charge f on f.care_booking_id = k.id and f.kind = 'service'"
        " where k.child_id = %s and k.month = %s and not exists (select 1 from care_booking n where n.supersedes = k.id)",
        (kid, month),
    ).fetchone()


def test_the_migration_moves_january_and_every_later_booking_is_at_the_one_campus(school):
    c, s = school
    book(c, s, s["kid"], DEC)
    book(c, s, s["kid"], JAN)
    book(c, s, s["second"], JAN, [{**x, "from_on": "2027-01-12"} for x in WEEK])
    club = c.execute(
        "insert into club (tenant_id, campus_id, name, monthly_fee, min_age_months) values (%s, %s, 'Chess', 1800, 0)"
        " returning id",
        (s["tenant"], s["other"]),
    ).fetchone()["id"]
    before = {k: standing(c, s[k], JAN) for k in ("kid", "second")}

    c.execute(MIGRATION.read_text())
    c.execute(MIGRATION.read_text())  # twice changes nothing more

    for k in ("kid", "second"):
        now = standing(c, s[k], JAN)
        assert now["campus_id"] == s["neev"] and now["version"] == before[k]["version"] + 1
        same = ("fee", "amount", "due_on", "days", "from_on")
        assert [now[x] for x in same] == [before[k][x] for x in same]
    assert standing(c, s["kid"], DEC)["campus_id"] == s["other"]  # a month before it is left alone
    assert c.execute("select campus_id from club where id = %s", (club,)).fetchone()["campus_id"] == s["neev"]
    owed = c.execute(
        "select sum(amount) as n from fee_charge where family_id = %s and service_month = %s",
        (s["family"], JAN),
    ).fetchone()["n"]
    assert owed == before["kid"]["amount"] + before["second"]["amount"]

    book(c, s, s["kid"], FEB)  # asked for the other campus
    assert standing(c, s["kid"], FEB)["campus_id"] == s["neev"]


def test_a_school_with_no_such_setting_books_at_any_campus(school):
    c, s = school
    book(c, s, s["kid"], FEB)
    assert standing(c, s["kid"], FEB)["campus_id"] == s["other"]


def test_the_office_reads_a_claims_screenshot(school, tmp_path, monkeypatch):
    c, s = school
    monkeypatch.setattr(claim_files, "ROOT", tmp_path / "claims")
    parent = c.execute(
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
        (s["tenant"], s["family"]),
    ).fetchone()["id"]
    claim = c.execute(
        "select pii.parent_claim_payment(%s, 500, date '2026-12-20', '435912887104', gen_random_uuid()) as id",
        (parent,),
    ).fetchone()["id"]
    with pytest.raises(claim_files.Refused) as no:
        claim_files.get(c, claim)
    assert no.value.status == 404
    data = b"\x89PNG\r\n\x1a\n" + b"0" * 20
    claim_files.keep(c, claim, data, ".png")
    assert claim_files.get(c, claim) == (".png", data)
