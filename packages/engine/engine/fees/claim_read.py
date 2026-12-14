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
_TWELVE = re.compile(r"(?<![A-Za-z0-9])\d{12}(?![A-Za-z0-9])")
_NEFT = re.compile(r"(?<![A-Za-z0-9])[A-Za-z0-9]{16,22}(?![A-Za-z0-9])")
_UPI_LABEL = re.compile(
    r"\b(?:UTR|UPI\s*Ref(?:erence)?(?:\s*(?:No|Number|ID))?|UPI\s*transaction\s*ID|RRN)\b", re.I
)
_UTR_LABEL = re.compile(r"\bUTR\b", re.I)
_GENERIC_LABEL = re.compile(r"\btransaction\s*(?:ID|No|Number)\b|\bRef(?:erence)?\s*(?:No|Number|ID)\b", re.I)


def _after(lines: list[str], label: re.Pattern[str]):
    """For each label, the text after it on its line and the two lines below: [segment, ...] per label."""
    for i, line in enumerate(lines):
        for m in label.finditer(line):
            yield [line[m.end() :], *lines[i + 1 : i + 3]]


def _first(lines: list[str], label: re.Pattern[str], token: re.Pattern[str], ok=lambda s: True) -> str | None:
    for segments in _after(lines, label):
        for seg in segments:
            for t in token.finditer(seg):
                if ok(t.group()):
                    return t.group()
    return None


def _reference(lines: list[str]) -> str | None:
    got = _first(lines, _UPI_LABEL, _TWELVE)
    if got:
        return got
    got = _first(
        lines, _UTR_LABEL, _NEFT, lambda s: any(c.isdigit() for c in s) and any(c.isalpha() for c in s)
    )
    if got:
        return got
    got = _first(lines, _GENERIC_LABEL, _TWELVE)
    if got:
        return got
    alone = {t.group() for line in lines for t in _TWELVE.finditer(line)}
    return alone.pop() if len(alone) == 1 else None


_RUPEES = re.compile(r"(?:₹|\bRs\.?|\bINR)\s*(\d(?:[\d,]*\d)?(?:\.\d{1,2})?)", re.I)


def _amount(lines: list[str]) -> str | None:
    seen = {
        Decimal(m.group(1).replace(",", "")).quantize(Decimal("0.01"))
        for line in lines
        for m in _RUPEES.finditer(line)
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
