"""The pay link inside a fee reminder (ADR 0227 items 5, 6): off until the school's `fees.pay_link` switch is on; then the
office's click makes one parent's link and that parent's message carries it. The token is in the message only; the
database keeps its sha-256. Every person is made up; rolled back."""

import hashlib
import os
import re
from datetime import date
from decimal import Decimal
from urllib.parse import unquote

import pytest

from engine.core import db, settings
from engine.fees import remind
from tests import fee_rows
from tests.test_fee_remind import _charge, _parent

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

TODAY = date(2026, 12, 8)
SITE = "https://console.example.test"
LINE = re.compile(
    r"^Pay here by UPI or bank transfer: https://console\.example\.test/pay/([A-Za-z0-9_-]{43})$", re.M
)


@pytest.fixture
def school(monkeypatch):
    """One family: Arjun with 75,000 due; two parents with phones (Meera first, then Raj)."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        monkeypatch.setattr(settings, "school_today", lambda conn: TODAY)
        fam = fee_rows.a_family(c, s)
        s["family"] = fam
        s["arjun"] = fee_rows.a_child(c, s, fam, "G3", first="Arjun")
        _charge(c, s, fam, s["arjun"], "1st instalment", 75000, date(2026, 6, 15))
        s["parents"] = [_parent(c, s, fam, "Meera", "9876500001"), _parent(c, s, fam, "Raj", "9876500002")]
        yield c, s
        c.rollback()


def switch(c, s, on: bool, days: int = 14):
    c.execute(
        "insert into config (tenant_id, key, value) values (%s, 'fees.pay_link', %s::jsonb)"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (s["tenant"], f'{{"on": {"true" if on else "false"}, "days": {days}}}'),
    )


def links(c, s):
    return c.execute(
        "select parent_id, token_hash, made_by, expires_at > now() as live,"
        " expires_at <= created_at + interval '14 days' as within from parent_pay_link where tenant_id = %s"
        " order by expires_at, id",  # made in one transaction they share created_at; an ended link ends first
        (s["tenant"],),
    ).fetchall()


def test_the_message_carries_the_pay_link_on_its_own_line_before_the_sign_off():
    lines = [remind.Line("Arjun", "1st instalment", Decimal(75000), date(2026, 6, 15))]
    plain = remind.message("Meera", ["Arjun"], lines, Decimal(75000))
    with_link = remind.message("Meera", ["Arjun"], lines, Decimal(75000), pay_link=f"{SITE}/pay/abc")
    assert "Pay here" not in plain
    rows = with_link.split("\n")
    at = rows.index(f"Pay here by UPI or bank transfer: {SITE}/pay/abc")
    assert rows[at + 1] == "Warm regards,"
    assert [r for r in rows if r != rows[at]] == plain.split("\n")  # nothing else changes


def test_switched_off_no_link_is_made_and_the_message_is_todays(school):
    c, s = school
    plain = remind.family(c, s["family"], by="office@school.test")
    asked = remind.family(c, s["family"], by="office@school.test", pay_link_for=0, site=SITE)
    assert plain["pay_links"] is False and asked["pay_links"] is False
    assert [r.text for r in asked["reminders"]] == [r.text for r in plain["reminders"]]
    assert links(c, s) == []
    switch(c, s, False)  # the row there and off is the same as no row
    assert (
        remind.family(c, s["family"], by="office@school.test", pay_link_for=0, site=SITE)["pay_links"]
        is False
    )
    assert links(c, s) == []


def test_switched_on_only_the_parent_asked_for_gets_a_link_and_only_its_hash_is_kept(school):
    c, s = school
    switch(c, s, True)
    seen = remind.family(
        c, s["family"], by="office@school.test"
    )  # a page view: says the switch is on, makes nothing
    assert seen["pay_links"] is True and links(c, s) == []
    assert all("Pay here" not in r.text for r in seen["reminders"])

    got = remind.family(c, s["family"], by="office@school.test", pay_link_for=1, site=SITE + "/")
    meera, raj = got["reminders"]
    assert "Pay here" not in meera.text
    token = LINE.search(raj.text).group(1)
    assert unquote(raj.wa_link.split("?text=")[1]) == raj.text  # the chat opens with the same words
    (row,) = links(c, s)
    assert row["parent_id"] == s["parents"][1] and row["made_by"] == "office@school.test"
    assert row["token_hash"] == hashlib.sha256(token.encode()).hexdigest()
    assert row["live"] and row["within"]
    assert token not in str(
        c.execute("select * from parent_pay_link").fetchall()
    )  # the token itself is kept nowhere


def test_a_new_link_ends_the_parents_older_one(school):
    c, s = school
    switch(c, s, True, days=3)
    first = LINE.search(
        remind.family(c, s["family"], by="a@school.test", pay_link_for=0, site=SITE)["reminders"][0].text
    ).group(1)
    second = LINE.search(
        remind.family(c, s["family"], by="a@school.test", pay_link_for=0, site=SITE)["reminders"][0].text
    ).group(1)
    assert first != second
    old, new = links(c, s)
    assert (old["live"], new["live"]) == (False, True)
    days = c.execute(
        "select extract(epoch from max(expires_at) - now()) / 86400 as d from parent_pay_link where tenant_id = %s",
        (s["tenant"],),
    ).fetchone()["d"]
    assert 2.9 < float(days) <= 3  # the switch's own "days"


@pytest.mark.parametrize(
    "site", [None, "", "http://console.example.test", "javascript:alert(1)", "console.example.test"]
)
def test_a_site_that_is_not_https_gets_no_link(school, site):
    c, s = school
    switch(c, s, True)
    got = remind.family(c, s["family"], by="a@school.test", pay_link_for=0, site=site)
    assert all("Pay here" not in r.text for r in got["reminders"]) and links(c, s) == []


@pytest.mark.parametrize("site", ["http://localhost:3100", "http://127.0.0.1:3100"])
def test_a_developers_own_machine_may_be_http(school, site):
    c, s = school
    switch(c, s, True)
    got = remind.family(c, s["family"], by="a@school.test", pay_link_for=0, site=site)
    assert f"Pay here by UPI or bank transfer: {site}/pay/" in got["reminders"][0].text


@pytest.mark.parametrize("which", [-1, 2, 99])
def test_a_parent_who_is_not_in_the_reminder_gets_no_link(school, which):
    c, s = school
    switch(c, s, True)
    got = remind.family(c, s["family"], by="a@school.test", pay_link_for=which, site=SITE)
    assert all("Pay here" not in r.text for r in got["reminders"]) and links(c, s) == []


def test_the_click_list_for_the_whole_school_never_makes_a_link(school):
    c, s = school
    switch(c, s, True)
    items, _ = remind.reminders(c, by="a test")
    assert len(items) == 2 and all("Pay here" not in r.text for r in items) and links(c, s) == []
