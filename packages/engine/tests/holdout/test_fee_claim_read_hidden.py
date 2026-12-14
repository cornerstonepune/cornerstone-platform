"""Hidden edges of reading a payment screenshot (ADR 0232): what must never be taken for a UTR, an amount or a date, and
what the route must never keep or say. Made up."""

import base64
import logging

import pytest
from fastapi.testclient import TestClient

from engine.api.routes import fees as fee_routes
from engine.fees.claim_read import read_receipt
from tests import claim_receipts as r

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
EMPTY = {"reference": None, "amount": None, "paid_on": None}


def ref(lines):
    return read_receipt(lines)["reference"]


def test_a_phone_number_is_not_a_utr():
    assert ref(["Paid to 9876543210", "₹500"]) is None


def test_a_masked_account_is_not_a_utr():
    assert ref(["Debited from XXXXXXXX1234", "A/c 1234XXXX5678"]) is None


def test_app_own_ids_are_not_the_utr():
    assert (
        ref(["Transaction ID", "T2612141605123456789012", "Google transaction ID", "CICAgKD123456789012"])
        is None
    )


def test_a_labelled_utr_beats_an_unlabelled_twelve_digit_number():
    assert ref(["Order ID: 998877665544", f"UPI Ref No. {r.UTR}"]) == r.UTR


def test_a_generic_label_counts_only_with_twelve_digits():
    assert ref(["Ref No", "12345678"]) is None
    assert ref(["Transaction ID", r.UTR]) == r.UTR


def test_a_label_more_than_two_lines_above_does_not_reach():
    assert ref(["UTR", "Paid", "To someone", "Bank", "111122223333", "444455556666"]) is None


def test_thirteen_digits_are_not_a_utr():
    assert ref(["UTR: 4348123456789"]) is None


def test_neft_needs_letters_and_digits_and_a_label():
    assert ref(["UTR Number", "ABCDEFGHIJKLMNOPQR"]) is None
    assert ref(["Reference", "1234567890123456"]) is None
    assert ref(["MADE426348123456"]) is None


def test_the_same_amount_twice_is_one_amount_and_paise_count():
    assert read_receipt(["₹2,001.50", "Rs. 2001.50"])["amount"] == "2001.50"
    assert read_receipt(["INR 2,001.00", "₹2,001.50"])["amount"] is None


def test_a_number_without_a_currency_is_not_the_amount():
    assert read_receipt(["2,001", "Paid"])["amount"] is None


def test_dates_in_each_written_form():
    for line in ["14 December 2026", "Dec 14, 2026", "14/12/2026", "14-Dec-2026", "on 14 Dec 2026 at 4 pm"]:
        assert read_receipt([line])["paid_on"] == "2026-12-14", line


def test_an_impossible_date_is_not_a_date():
    assert read_receipt(["31/02/2026"])["paid_on"] is None


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", "test-key")
    from engine.api.app import app

    with TestClient(app) as c:
        yield c


def post(client, b64: str, ext: str = ".png", key: str = "test-key"):
    return client.post("/fees/claims/read", json={"b64": b64, "ext": ext}, headers={"x-engine-key": key})


def test_the_route_needs_the_engine_key(client, monkeypatch):
    monkeypatch.setattr(fee_routes, "screenshot_lines", lambda data: r.GPAY)
    assert post(client, base64.b64encode(PNG).decode(), key="wrong").status_code in (401, 403)


def test_bad_base64_and_non_images_read_nothing(client, monkeypatch):
    called = []
    monkeypatch.setattr(fee_routes, "screenshot_lines", lambda data: called.append(1) or r.GPAY)
    assert post(client, "not base64!!").json() == EMPTY
    assert post(client, base64.b64encode(b"hello world").decode(), ".jpg").json() == EMPTY
    assert called == []


def test_nothing_read_reaches_the_log(client, monkeypatch, caplog):
    monkeypatch.setattr(fee_routes, "screenshot_lines", lambda data: r.PAYTM)
    with caplog.at_level(logging.DEBUG):
        got = post(client, base64.b64encode(PNG).decode())
    assert got.json()["reference"] == r.UTR
    assert r.UTR not in caplog.text and "2,001" not in caplog.text


def test_review_the_same_line_value_wins_over_a_number_below():
    assert ref(["UTR No: SBIN324123456789", "Beneficiary A/c 123456789012"]) == "SBIN324123456789"


def test_review_a_phone_with_country_code_is_not_a_utr():
    assert ref(["+919876543210"]) is None
    assert ref(["UPI Ref No / / 919876543210"]) is None


def test_review_a_masked_run_is_not_a_utr():
    assert ref(["********123456789012"]) is None
    assert ref(["XX123456789012"]) is None


def test_review_a_labelled_line_below_is_not_the_utr():
    assert ref(["UTR", "Mobile 919876543210", "Account 123456789012"]) is None


def test_review_app_ids_after_a_utr_label_are_not_neft_utrs():
    assert ref(["UTR", "T2412141234567890"]) is None
    assert ref(["UTR", "CICAgKD1234567890"]) is None


def test_review_an_ocr_slip_in_the_amount_gives_no_amount():
    assert read_receipt(["₹2,0O1"])["amount"] is None
    assert read_receipt(["₹ 2,001.5O"])["amount"] is None
    assert read_receipt(["₹1,00,000"])["amount"] == "100000.00"
