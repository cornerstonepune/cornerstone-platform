"""The vendor list (supabase/migrations/20270627100000_finance_vendors.sql, ADR 0313): a vendor is made by its first bill and found again whatever the
capitals and spaces, keeps its number, and takes only tax numbers that can be real. Everything is made up and rolled back."""

import os

import psycopg
import pytest

from tests import rows
from tests.test_finance_bills import add, bill, c, refused, s  # noqa: F401  the same school and owner

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
SAVE = "select public.finance_vendor_save(%s, %s, %s, %s)"
GSTIN = "27AAPFU0939F1ZV"  # the sample number the format is commonly shown with


def vendors(c):  # noqa: F811
    return {v["name"]: v for v in c.execute("select public.finance_vendors_get() as g").fetchone()["g"]}


def test_a_bill_finds_its_vendor_by_name_or_makes_it(c, s):  # noqa: F811
    one = add(c, s, "Made-up  Power Co ", kind="Electricity & water", no="A1", amount=1000)
    two = add(c, s, "MADE-UP power co", kind="Electricity & water", no="A2", amount=500)
    other = add(c, s, "Made-up Landlord Two", amount=70)
    got = vendors(c)
    assert "MADE-UP power co" not in got
    power, landlord = got["Made-up Power Co"], got["Made-up Landlord Two"]
    assert landlord["no"] == power["no"] + 1
    assert power["kind"] == "Electricity & water"
    assert bill(c, one)["vendor"] == bill(c, two)["vendor"] == "Made-up Power Co"
    refused(
        c,
        "select public.finance_bill_add('made-up  power co', 'Rent', 'a1', '2027-06-03', '2027-06-10', '2027-06-01', 9, 0, 'school', null, %s, null)",
        (s["entity"],),
        "already entered",
    )
    # rent has no number: the same bill typed with other spaces, a pasted no-break space too, is still the same bill
    rent = "select public.finance_bill_add(%s, 'Rent', null, '2027-06-03', '2027-06-10', '2027-06-01', 70, 0, 'school', null, %s, null)"
    for name in ("Made-up  Landlord Two", "made-up\u00a0landlord two "):
        refused(c, rent, (name, s["entity"]), "the same bill is already entered")
    refused(c, "delete from pii.finance_vendor where id = %s", (power["id"],), "never deleted")
    refused(c, "update pii.finance_vendor set no = 9999 where id = %s", (power["id"],), "keeps its number")
    assert bill(c, other)


def test_a_vendor_takes_only_tax_numbers_that_can_be_real(c, s):  # noqa: F811
    add(c, s, "Made-up Power Co", no="A1")
    add(c, s, "Made-up Landlord Two")
    got = vendors(c)
    v, w = got["Made-up Power Co"]["id"], got["Made-up Landlord Two"]["id"]
    refused(c, SAVE, (v, "ABC", "", ""), "a PAN is five letters")
    refused(c, SAVE, (v, "", "27AAPFU0939F1Z", ""), "a GSTIN is 15")
    refused(c, SAVE, (v, "", "27AAPFU0939F1ZW", ""), "mistyped")
    refused(c, SAVE, (v, "", "27AAPFU0993F1ZV", ""), "mistyped")
    refused(c, SAVE, (v, "ABCDE1234F", GSTIN, ""), "not the one inside")
    refused(c, SAVE, (v, "", "", "Nothing we buy"), "usually for")
    c.execute(SAVE, (v, "", "27 aapfu0939f1zv", "Rent"))
    now = vendors(c)["Made-up Power Co"]
    assert (now["pan"], now["gstin"], now["usual_kind"]) == ("AAPFU0939F", GSTIN, "Rent")
    refused(c, SAVE, (w, "", GSTIN, ""), "already on Made-up Power Co")
    c.execute(SAVE, (v, "", "", ""))
    assert vendors(c)["Made-up Power Co"]["pan"] is None


def test_only_an_owner_opens_the_list(c, s):  # noqa: F811
    add(c, s)
    rows.asking_as(c, rows.a_person(c, "vendor-coordinator@cornerstone.test", role="coordinator"))
    refused(c, "select public.finance_vendors_get()", (), "only a founder", psycopg.Error)
