"""POST /fees/reminder (ADR 0151, Nimish 7 Dec 2026: the fee desk's WhatsApp button): one family's reminder, as the
office's desk asks for it. The words and the sum are `fees/remind.py`'s (ADR 0158), the same as the click-list's: what is
due today, one message per parent with a phone, held while the family has an open fee check. The site calls with the
engine's key and the person's email as `actor`. Every person is made up; rolled back."""

import os
from datetime import date
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient

from engine.api import deps
from engine.api.app import app
from engine.fees import remind
from tests import fee_rows, rows
from tests.test_fee_remind import (
    school,  # noqa: F401  the click-list's made-up family: 75,000 due, two parents
)

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def ask(school, monkeypatch):  # noqa: F811
    c, s = school
    _, email = rows.a_member_of_staff(c)
    monkeypatch.setenv("ENGINE_KEY", "k")
    app.dependency_overrides[deps.get_conn] = lambda: c
    try:
        with TestClient(app, headers={"X-Engine-Key": "k"}) as client:
            yield (
                c,
                s,
                lambda family, actor=email: client.post(
                    "/fees/reminder", json={"actor": actor, "family_id": str(family)}
                ),
            )
    finally:
        app.dependency_overrides.clear()


def test_the_family_s_reminder_is_one_message_per_parent_with_the_click_list_s_words(ask):
    c, s, post = ask
    fee_rows.a_payment(c, s, s["family"], 5000, date(2026, 11, 1))
    got = post(s["family"])
    assert got.status_code == 200, got.text
    body = got.json()
    assert (body["state"], body["due"]) == ("due", "₹70,000")
    assert [r["parent_first_name"] for r in body["reminders"]] == ["Meera", "Raj"]
    same, _ = remind.reminders(c, by="a test")
    assert [r["wa_link"] for r in body["reminders"]] == [r.wa_link for r in same]
    assert body["reminders"][0]["wa_link"] == "https://wa.me/919876500001?text=" + quote(
        same[0].text, safe=""
    )


def test_a_family_with_an_open_check_is_held_and_one_with_nothing_due_gets_nothing(ask):
    c, s, post = ask
    c.execute(
        "insert into fee_check (tenant_id, plan_id, family_id, child_id, reason, raised_by)"
        " values (%s, %s, %s, %s, 'red marks say 0 (sheet row 6)', 'a test')",
        (s["tenant"], s["plan"], s["family"], s["arjun"]),
    )
    held = post(s["family"]).json()
    assert (held["state"], held["reminders"]) == ("held", [])
    c.execute("update fee_check set settled_at = now(), settled_by = 'karthik', settle_note = 'right'")
    fee_rows.a_payment(c, s, s["family"], 75000, date(2026, 12, 1))
    none = post(s["family"]).json()
    assert (none["state"], none["reminders"]) == ("nothing due", [])


def test_a_family_whose_parents_have_no_phone_says_so(ask):
    c, s, post = ask
    c.execute("update pii.parent set phone = null where parent_id = any(%s)", (s["parents"],))
    got = post(s["family"]).json()
    assert (got["state"], got["reminders"]) == ("no phone", [])


def test_a_sign_in_off_the_staff_list_and_another_school_s_family_are_refused(ask):
    c, s, post = ask
    no = post(s["family"], actor="nobody@school.invalid")
    assert no.status_code == 403 and "not on the staff list" in no.json()["detail"]
    other = c.execute(
        "insert into tenant (slug, name) values ('other-fees', 'Other') returning id"
    ).fetchone()["id"]
    theirs = c.execute("insert into family (tenant_id) values (%s) returning id", (other,)).fetchone()["id"]
    assert post(theirs).status_code == 404
    assert post("not-a-uuid").status_code == 422
