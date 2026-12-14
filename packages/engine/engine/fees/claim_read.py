"""The UTR, amount and date on a parent's payment screenshot (ADR 0232), from its text lines (the OCR reader's
`lines`). Pure: no image, no database, no service. A field that cannot be pinned to one value is None: the parent types
it. Nothing here logs or keeps what it reads."""

from typing import TypedDict


class Receipt(TypedDict):
    reference: (
        str | None
    )  # the UTR / transaction number: 12 digits (UPI, IMPS) or 16-22 letters and digits (NEFT)
    amount: str | None  # rupees with two decimals, "2001.00"
    paid_on: str | None  # ISO date, "2026-12-14"


def read_receipt(lines: list[str]) -> Receipt:
    """ADR 0232 item 2, exactly. The UTR: a 12-digit number labelled UTR, UPI Ref (No), UPI transaction ID, UPI
    reference or RRN, on the label's line or within the two lines below; else a generic "Transaction ID" / "Ref No"
    label that holds exactly 12 digits; else the one standalone 12-digit number in all the lines, only if there is
    exactly one. A NEFT UTR: 16-22 characters of letters and digits (both present) after a UTR label. Never a
    10-digit number, a masked account (X…1234), PhonePe's T… id or Google's CIC… id. The amount: the one value written
    after ₹, Rs, Rs. or INR (commas and paise allowed; the same value written twice is one); two different values →
    None. The date: the first of 14 Dec 2026, 14 December 2026, Dec 14, 2026, 14/12/2026, 14-12-2026, 14-Dec-2026
    (day first for the numeric forms) that is a real date."""
    raise NotImplementedError
