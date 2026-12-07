"""The bank statement tally: read a statement the office downloaded, keep its money-in lines, and propose the one
recorded payment each line is (ADR 0142: proposed when amount and date agree; a person confirms on SO-bank-tally).

A line's narration carries payers' names: lines live in `pii.fee_bank_line` and are never printed or logged. A
standing payment: not a reversal and no reversal points at it."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import TypedDict

from engine.core import db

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
NARRATION = ("transaction remarks", "narration", "description", "particulars", "remarks")
REFERENCE = ("cheque number", "chq./ref.no.", "chq / ref number", "reference", "ref no.")
DATES = ("%d/%m/%Y", "%d-%m-%Y", "%d-%b-%Y", "%d/%m/%y", "%Y-%m-%d")


@dataclass(frozen=True)
class BankLine:
    line_on: date
    amount: Decimal
    narration: str
    reference: str


class Loaded(TypedDict):
    statement_id: str
    lines: int  # money-in lines read from the file
    new: int  # lines not seen in an earlier upload
    already: int  # lines an earlier upload already holds
    unread: int  # rows below the headings with money in but a date or amount that does not read
    proposed: int  # open lines that now have a proposed payment
    open: int  # lines still waiting for a person (no match, not set aside)


def read_statement(text: str) -> tuple[list[BankLine], int]:
    """→ (the money-in lines, the number of unread rows). Pure. The CSV (`csv.reader`) may have title rows: the
    heading row is the first whose cells (stripped, lower case, inner spaces collapsed) include one of DATE and one of
    CREDIT; NARRATION and REFERENCE are optional (blank when absent). No such row: ValueError("the statement has no
    date and money-in columns; it needs one of: <DATE>, and one of: <CREDIT>").
    Below it, a row whose credit cell is blank or reads 0 is skipped (a withdrawal). Else the amount is the cell
    without commas, spaces or '₹' (`Decimal`, must be > 0) and the date reads with one of DATES; when either does not
    read, the row is unread (counted, not kept)."""
    raise NotImplementedError


def load(conn: db.Conn, file_name: str, text: str, *, by: str) -> Loaded:
    """Store one uploaded statement and propose payments, in one transaction. The school is `db.tenant_slug()`'s.
    `read_statement(text)`; a `fee_bank_statement` row (file_name, from_on/to_on = the first and last line dates,
    loaded_by = `by`); each line into `pii.fee_bank_line` with `on conflict (tenant_id, line_on, amount, narration,
    reference) do nothing` (`already` when it was there). Then `propose(conn, tenant)`."""
    raise NotImplementedError


def propose(conn: db.Conn, tenant: db.Id) -> int:
    """For every open line of the school (no `fee_bank_match`, `proposed_payment_id` null), in (line_on, id) order: the
    candidates are standing payments by 'transfer' or 'cheque' of the same amount, with `abs(paid_on - line_on) <=
    match_days` (the school's newest `fee_plan` by `starts_on`), in no `fee_bank_match` and proposed for no other line.
    Exactly one candidate: set `proposed_payment_id`. None or two: leave it for a person. → lines proposed now."""
    raise NotImplementedError


def check_bank(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 9: every bank line is matched to one payment of the same amount, set aside with a note, or open
    (listed for a person on SO-bank-tally); no payment is matched to two lines; and the standing transfers and cheques
    dated on or before the last statement's `to_on` with no bank line are counted (listed there too). → `PASS
    bank-tally: <n> lines: <m> matched, <s> set aside, <o> open for a person; <t> recorded transfers with no bank line,
    listed` or FAIL with the count that breaks it."""
    raise NotImplementedError
