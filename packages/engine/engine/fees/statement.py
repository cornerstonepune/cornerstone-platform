"""Reading a bank statement's file: the money-in lines of any statement (ADR 0144), or a named account's whole statement, both
ways, checked against the bank's own balance (ADR 0310). Pure: no database, nothing printed (a line carries payers' names)."""

import csv
import io
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation

# The headings a statement may use, by what they hold (lower case, spaces collapsed). The first one in each list
# found in the heading row is used. ICICI's net-banking CSV first (ADR 0144); a bank's other names after it.
DATE = ("value date", "transaction date", "txn date", "date")
CREDIT = (
    "deposit amount (inr )",
    "deposit amount (inr)",
    "deposit amount",
    "credit amount",
    "credit",
    "cr amount",
)
DEBIT = (
    "withdrawal amount (inr )",
    "withdrawal amount (inr)",
    "withdrawal amount",
    "debit amount",
    "debit",
    "dr amount",
)
BALANCE = ("balance (inr )", "balance (inr)", "balance", "closing balance", "available balance")
NARRATION = ("transaction remarks", "narration", "description", "particulars", "remarks")
REFERENCE = ("cheque number", "chq./ref.no.", "chq / ref number", "reference", "ref no.")
DATES = ("%d/%m/%Y", "%d-%m-%Y", "%d-%b-%Y", "%d/%m/%y", "%Y-%m-%d")


@dataclass(frozen=True)
class BankLine:
    line_on: date
    amount: Decimal
    narration: str
    reference: str


@dataclass(frozen=True)
class Statement:
    """A whole statement of one account: both ways, with the bank's own balance either side (ADR 0310)."""

    came_in: list[BankLine]
    went_out: list[BankLine]
    opens: Decimal
    closes: Decimal
    last4: str | None  # the account number's last digits, when the title rows say it


def read_statement(text: str) -> tuple[list[BankLine], int]:
    """→ (the money-in lines, the number of unread rows). Pure. The CSV (`csv.reader`) may have title rows: the
    heading row is the first whose cells (stripped, lower case, inner spaces collapsed) include one of DATE and one of
    CREDIT; NARRATION and REFERENCE are optional (blank when absent). No such row: ValueError("the statement has no
    date and money-in columns; it needs one of: <DATE>, and one of: <CREDIT>").
    Below it, a row whose credit cell is blank or reads 0 is skipped (a withdrawal). Else the amount is the cell
    without commas, spaces or '₹' (`Decimal`, must be > 0) and the date reads with one of DATES; when either does not
    read, the row is unread (counted, not kept)."""
    rows = list(csv.reader(io.StringIO(text)))
    for at, row in enumerate(rows):
        head = [_norm(cell) for cell in row]
        d, c = _first(DATE, head), _first(CREDIT, head)
        if d is not None and c is not None:
            break
    else:
        raise ValueError(
            "the statement has no date and money-in columns; it needs one of: "
            + ", ".join(DATE)
            + ", and one of: "
            + ", ".join(CREDIT)
        )
    n, r = _first(NARRATION, head), _first(REFERENCE, head)
    lines: list[BankLine] = []
    unread = 0
    for row in rows[at + 1 :]:
        cells = [x.strip() for x in row] + [""] * (len(head) - len(row))
        raw = cells[c].replace(",", "").replace("₹", "").replace(" ", "")
        if raw == "":
            continue
        try:
            amount = Decimal(raw)
        except InvalidOperation:
            amount = None
        if amount is not None and amount.is_finite() and amount == 0:
            continue
        line_on = _read_date(cells[d])
        if amount is None or line_on is None or not _is_money(amount):
            unread += 1
            continue
        lines.append(
            BankLine(line_on, amount, cells[n] if n is not None else "", cells[r] if r is not None else "")
        )
    return lines, unread


def read_account(text: str) -> Statement:
    """A named account's statement, whole or not at all (ADR 0310). Pure. Beside `read_statement`'s headings it needs one
    of DEBIT and one of BALANCE. Every row with money must read, move money one way, and move the balance by just that
    much, oldest first or newest first; else ValueError says which row (its number in the file) does not."""
    rows = list(csv.reader(io.StringIO(text)))
    at, head, cols = _headings(rows)
    lines = [got for n, row in enumerate(rows[at + 1 :], at + 2) if (got := _moved(n, row, head, cols))]
    if not lines:
        raise ValueError("the statement has no lines")
    oldest = _breaks(lines)
    newest = _breaks(lines[::-1])
    if oldest and newest:
        first = min(oldest, newest, key=len)
        raise ValueError(
            f"the balance does not follow at row {first[0]} of the file: a line is missing or was changed."
            " Download the statement again and upload it as it comes"
        )
    if oldest or (not newest and lines[0].line.line_on > lines[-1].line.line_on):
        lines.reverse()
    return Statement(
        [x.line for x in lines if x.signed > 0],
        [x.line for x in lines if x.signed < 0],
        lines[0].balance - lines[0].signed,
        lines[-1].balance,
        _account(rows[:at]),
    )


@dataclass(frozen=True)
class _Moved:
    """One row that moved money: its number in the file, by how much, and the balance the bank printed after it."""

    row: int
    line: BankLine
    signed: Decimal
    balance: Decimal


def _headings(rows: list[list[str]]) -> tuple[int, list[str], tuple[int, int, int, int]]:
    """→ (the heading row, its cells, the columns of the date, money out, money in and the balance)."""
    for at, row in enumerate(rows):
        head = [_norm(cell) for cell in row]
        d, out, into, bal = (_first(names, head) for names in (DATE, DEBIT, CREDIT, BALANCE))
        if d is not None and out is not None and into is not None and bal is not None:
            return at, head, (d, out, into, bal)
    raise ValueError(
        "the statement needs a row of headings with the date, money out, money in and the balance,"
        " such as: Value Date, Withdrawal Amount, Deposit Amount, Balance"
    )


def _account(titles: list[list[str]]) -> str | None:
    """The last four digits of the account number the title rows say, masked or whole."""
    for row in titles:
        line = " ".join(row).lower()
        got = re.search(r"(?<![0-9a-z])[0-9x*]{5,14}([0-9]{4})(?![0-9])", line)
        if got and "account" in line:
            return got[1]
    return None


def _moved(number: int, row: list[str], head: list[str], cols: tuple[int, int, int, int]) -> _Moved | None:
    """The row's movement; None for a row that is no line (words or totals at the foot, no money). ValueError when it is a
    line and does not read."""
    cells = [x.strip() for x in row] + [""] * (len(head) - len(row))
    day, (out, into, balance) = cells[cols[0]], (_money(cells[c]) for c in cols[1:])
    line_on = _read_date(day)
    if (out is None or into is None) and line_on is None:
        return None
    if (out == 0 and into == 0) or not (day or cells[cols[3]]):  # no money, or the totals at the foot
        return None
    amount = out or into
    if (
        out is None
        or into is None
        or (out and into)
        or not amount
        or line_on is None
        or balance is None
        or not _is_money(amount)
    ):
        raise ValueError(f"row {number} of the file does not read: its date, amount or balance")
    n, r = _first(NARRATION, head), _first(REFERENCE, head)
    says = [cells[c] if c is not None else "" for c in (n, r)]
    return _Moved(number, BankLine(line_on, amount, says[0], says[1]), into - out, balance)


def _breaks(lines: list[_Moved]) -> list[int]:
    """The rows whose balance is not the one before it moved by the row's own amount."""
    return [b.row for a, b in zip(lines, lines[1:], strict=False) if a.balance + b.signed != b.balance]


def _money(cell: str) -> Decimal | None:
    """A money cell: blank or a dash is 0, a balance may end in Cr or Dr (overdrawn), None when it is no number."""
    raw = re.sub(r"[,₹\s]", "", cell)
    owed = raw.lower().endswith("dr")
    raw = re.sub(r"(?i)[cd]r\.?$", "", raw)
    if raw in ("", "-"):
        return Decimal(0)
    try:
        value = Decimal(raw)
    except InvalidOperation:
        return None
    if not value.is_finite():
        return None
    near = round(value, 2)  # a sum kept in Excel can carry a stray 0.0000001
    value = near if abs(value - near) < Decimal("0.00001") else value
    return -value if owed else value


def _norm(cell: str) -> str:
    return " ".join(cell.split()).lower()


def _is_money(amount: Decimal) -> bool:
    """A positive rupee amount with at most two decimals that the database's numeric column holds."""
    return amount.is_finite() and 0 < amount < 10**10 and amount == amount.quantize(Decimal("0.01"))


def _first(names: tuple[str, ...], head: list[str]) -> int | None:
    for name in names:
        if _norm(name) in head:
            return head.index(_norm(name))
    return None


def _read_date(text: str) -> date | None:
    if re.fullmatch(r"[45]\d{4}(\.0+)?", text):  # Excel's own number for a day
        return date(1899, 12, 30) + timedelta(days=int(float(text)))
    for form in DATES:
        try:
            return datetime.strptime(text, form).date()
        except ValueError:
            continue
    return None
