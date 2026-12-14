"""The UTR, amount and date on a parent's payment screenshot (ADR 0232), from its text lines (the OCR reader's
`lines`). Pure: no image, no database, no service. A field that cannot be pinned to one value is None: the parent types
it. Nothing here logs or keeps what it reads."""

import re
from datetime import date
from decimal import Decimal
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
    return {"reference": _reference(lines), "amount": _amount(lines), "paid_on": _date(lines)}


# A token stands alone: not inside a longer run of letters or digits (so PhonePe's T… and Google's CIC… ids never match).
# Not after + or * (a phone or masked number) either, and not "91" + a mobile number (a phone with its country code).
_TWELVE = re.compile(r"(?<![A-Za-z0-9+*])(?!91[6-9]\d{9}(?!\d))\d{12}(?![A-Za-z0-9])")
_NEFT = re.compile(r"(?<![A-Za-z0-9])[A-Za-z0-9]{16,22}(?![A-Za-z0-9])")
_UPI_LABEL = re.compile(
    r"\b(?:UTR|UPI\s*Ref(?:erence)?(?:\s*(?:No|Number|ID))?|UPI\s*transaction\s*ID|RRN)\b", re.I
)
_UTR_LABEL = re.compile(r"\bUTR\b", re.I)
_GENERIC_LABEL = re.compile(r"\btransaction\s*(?:ID|No|Number)\b|\bRef(?:erence)?\s*(?:No|Number|ID)\b", re.I)


# A line below a label that carries a label of its own (an account, a phone, an order) is not this label's value.
_OTHER_LABEL = re.compile(r"\bA/c\b|\bAccount\b|\bMobile\b|\bPhone\b|\bOrder\b", re.I)


def _after(lines: list[str], label: re.Pattern[str], below: bool):
    """For each label: its line's text after it (below False), or the two lines below it that have no label of their
    own (below True)."""
    for i, line in enumerate(lines):
        for m in label.finditer(line):
            if below:
                yield [x for x in lines[i + 1 : i + 3] if not _OTHER_LABEL.search(x)]
            else:
                yield [line[m.end() :]]


def _first(
    lines: list[str], label: re.Pattern[str], token: re.Pattern[str], ok=lambda s: True, below: bool = False
) -> str | None:
    for segments in _after(lines, label, below):
        for seg in segments:
            for t in token.finditer(seg):
                if ok(t.group()):
                    return t.group()
    return None


def _neft_ok(s: str) -> bool:
    """Letters and digits both; never PhonePe's T + digits or Google's CIC… ids."""
    return (
        any(c.isdigit() for c in s)
        and any(c.isalpha() for c in s)
        and not re.fullmatch(r"T\d+", s)
        and not s.upper().startswith("CIC")
    )


def _reference(lines: list[str]) -> str | None:
    # The value on the label's own line comes before anything on the lines below.
    for below in (False, True):
        got = _first(lines, _UPI_LABEL, _TWELVE, below=below) or _first(
            lines, _UTR_LABEL, _NEFT, _neft_ok, below=below
        )
        if got:
            return got
    for below in (False, True):
        got = _first(lines, _GENERIC_LABEL, _TWELVE, below=below)
        if got:
            return got
    alone = {t.group() for line in lines if not _OTHER_LABEL.search(line) for t in _TWELVE.finditer(line)}
    return alone.pop() if len(alone) == 1 else None


_RUPEES = re.compile(r"(?:₹|\bRs\.?|\bINR)\s*(\d[\dA-Za-z,.]*)", re.I)
# Whole token: digits in groups (2,001 or 1,00,000), then optionally exactly two paise. A letter, comma or lone dot
# stuck to it is an OCR slip: no amount from it.
_AMOUNT = re.compile(r"\d+(?:,\d+)*(?:\.\d{2})?")


def _amount(lines: list[str]) -> str | None:
    seen = {
        Decimal(m.group(1).replace(",", "")).quantize(Decimal("0.01"))
        for line in lines
        for m in _RUPEES.finditer(line)
        if _AMOUNT.fullmatch(m.group(1))
    }
    return f"{seen.pop():.2f}" if len(seen) == 1 else None


_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
_MONTH = r"(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)"
_DAY_MONTH_YEAR = re.compile(rf"(?<!\d)(\d{{1,2}})[ \-]+{_MONTH}\.?,?[ \-]+(\d{{4}})(?!\d)", re.I)
_MONTH_DAY_YEAR = re.compile(rf"\b{_MONTH}\.?\s+(\d{{1,2}}),?\s+(\d{{4}})(?!\d)", re.I)
_NUMERIC = re.compile(r"(?<!\d)(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})(?!\d)")


def _iso(day: str, month: int, year: str) -> str | None:
    try:
        return date(int(year), month, int(day)).isoformat()
    except ValueError:
        return None


def _date(lines: list[str]) -> str | None:
    for line in lines:
        found = []
        for m in _DAY_MONTH_YEAR.finditer(line):
            found.append((m.start(), _iso(m.group(1), _MONTHS.index(m.group(2)[:3].lower()) + 1, m.group(3))))
        for m in _MONTH_DAY_YEAR.finditer(line):
            found.append((m.start(), _iso(m.group(2), _MONTHS.index(m.group(1)[:3].lower()) + 1, m.group(3))))
        for m in _NUMERIC.finditer(line):
            found.append((m.start(), _iso(m.group(1), int(m.group(2)), m.group(3))))
        for _, iso in sorted(found, key=lambda f: f[0]):
            if iso:
                return iso
    return None
