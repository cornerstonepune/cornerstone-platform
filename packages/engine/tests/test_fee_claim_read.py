"""The UTR, amount and date read from a parent's payment screenshot (ADR 0232): fixed rules on the OCR's text lines,
and a route that never fails the parent. Made up; no image leaves the test."""

import base64

import pytest
from fastapi.testclient import TestClient

from engine.api.routes import fees as fee_routes
from engine.fees.claim_read import read_receipt
from tests import claim_receipts as r

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


@pytest.mark.parametrize("lines", [r.GPAY, r.PHONEPE, r.PAYTM], ids=["gpay", "phonepe", "paytm"])
def test_upi_receipts_give_the_utr_amount_and_date(lines):
    """Done when 1."""
    assert read_receipt(lines) == {"reference": r.UTR, "amount": "2001.00", "paid_on": "2026-12-14"}


def test_a_neft_receipt_gives_its_utr():
    """Done when 1: 16-22 letters and digits after a UTR label."""
    assert read_receipt(r.NEFT) == {"reference": r.NEFT_UTR, "amount": "2001.00", "paid_on": "2026-12-14"}


def test_what_cannot_be_pinned_to_one_value_is_left_for_the_parent():
    """Done when 1: two unlabelled 12-digit numbers, two different amounts."""
    got = read_receipt(["Paid", "₹2,001", "₹2,500", "111122223333", "444455556666", "14 Dec 2026"])
    assert got == {"reference": None, "amount": None, "paid_on": "2026-12-14"}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", "test-key")
    from engine.api.app import app

    with TestClient(app) as c:
        yield c


def post(client, data: bytes, ext: str = ".png"):
    return client.post(
        "/fees/claims/read",
        json={"b64": base64.b64encode(data).decode(), "ext": ext},
        headers={"x-engine-key": "test-key"},
    )


def test_the_route_reads_a_screenshot(client, monkeypatch):
    """Done when 2."""
    monkeypatch.setattr(fee_routes, "screenshot_lines", lambda data: r.PHONEPE)
    got = post(client, PNG)
    assert got.status_code == 200
    assert got.json() == {"reference": r.UTR, "amount": "2001.00", "paid_on": "2026-12-14"}


def test_the_route_never_fails_the_parent(client, monkeypatch):
    """Done when 2: the reader failing, or a PDF, gives empty fields with 200."""

    def boom(data):
        raise RuntimeError("the reader is down")

    monkeypatch.setattr(fee_routes, "screenshot_lines", boom)
    empty = {"reference": None, "amount": None, "paid_on": None}
    got = post(client, PNG)
    assert (got.status_code, got.json()) == (200, empty)
    monkeypatch.setattr(fee_routes, "screenshot_lines", lambda data: r.GPAY)
    got = post(client, b"%PDF-1.7\n" + b"\x00" * 64, ".pdf")
    assert (got.status_code, got.json()) == (200, empty)
