"""The bank statement tally: read a statement the office downloaded, keep its money-in lines, and propose the one
recorded payment each line is (ADR 0142: proposed when amount and date agree; a person confirms on SO-bank-tally).

A line's narration carries payers' names: lines live in `pii.fee_bank_line` and are never printed or logged. A
standing payment: not a reversal and no reversal points at it."""

import csv
import io
import re
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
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
ALERT_BY = "Bank alert e-mail (automatic)"  # loaded_by of the alert reader (alerts.BY)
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
    accepted: int  # parents' claims this load accepted by itself (ADR 0229)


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


def _norm(cell: str) -> str:
    return " ".join(cell.split()).lower()


def _is_money(amount: Decimal) -> bool:
    """A positive rupee amount with at most two decimals that the database's numeric column holds."""
    return amount.is_finite() and 0 < amount < 10**10 and amount == amount.quantize(Decimal("0.01"))


# A payment a bank line may still be matched to: not a reversal, not reversed, in no match, and not a part of another (ADR 0296).
_STANDING = (
    "p.reverses is null and p.part_of is null and not exists (select 1 from fee_payment r where r.reverses = p.id)"
    " and not exists (select 1 from fee_bank_match m where m.payment_id = p.id)"
)
# A line with no match: the person has not decided it.
_UNDECIDED = "not exists (select 1 from fee_bank_match m2 where m2.line_id = o.id)"
# Lines whose proposed payment no longer stands (reversed, or matched to another line).
_DEAD = (
    "o.proposed_payment_id is not null and " + _UNDECIDED + " and not exists"
    " (select 1 from fee_payment p where p.id = o.proposed_payment_id and " + _STANDING + ")"
)


def _first(names: tuple[str, ...], head: list[str]) -> int | None:
    for name in names:
        if _norm(name) in head:
            return head.index(_norm(name))
    return None


def _read_date(text: str) -> date | None:
    for form in DATES:
        try:
            return datetime.strptime(text, form).date()
        except ValueError:
            continue
    return None


def load(conn: db.Conn, file_name: str, text: str, *, by: str) -> Loaded:
    """Store one uploaded statement and propose payments, in one transaction. The school is `db.tenant_slug()`'s.
    `read_statement(text)`; a `fee_bank_statement` row (file_name, from_on/to_on = the first and last line dates,
    loaded_by = `by`); each line into `pii.fee_bank_line` with `on conflict (tenant_id, line_on, amount, narration,
    reference) do nothing` (`already` when it was there). Then `propose(conn, tenant)`."""
    return store(conn, file_name, *read_statement(text), by=by)


def store(conn: db.Conn, file_name: str, lines: list[BankLine], unread: int, *, by: str) -> Loaded:
    """`load`'s writing half, shared with the bank's alert e-mails (ADR 0231 item 4): one transaction, one
    `fee_bank_statement` (file_name, from_on/to_on = the first and last line dates, loaded_by = `by`), each line into
    `pii.fee_bank_line` (`on conflict ... do nothing`; `already` when it was there), then `accept_claims` and `propose`.

    ADR 0231 item 5, both ways: a line is also `already`, and not stored, when the school holds a line of the other
    source (an alert line for an upload, an uploaded line for an alert: `fee_bank_statement.loaded_by` = `alerts.BY` or
    not) with the same amount and `line_on` at most one day apart, where the alert line's reference (6+ characters
    after trimming, with a digit) is named by the other line's narration or reference."""
    new = 0
    with conn.transaction():
        tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        dates = [x.line_on for x in lines]
        statement = db.one(
            conn,
            "insert into fee_bank_statement (tenant_id, file_name, from_on, to_on, loaded_by)"
            " values (%s, %s, %s, %s, %s) returning id",
            (tenant, file_name, min(dates, default=None), max(dates, default=None), by),
        )["id"]
        for x in (y for y in lines if not _alert_holds(conn, tenant, statement, y, by == ALERT_BY)):
            got = conn.execute(
                "insert into pii.fee_bank_line (tenant_id, statement_id, line_on, amount, narration, reference)"
                " values (%s, %s, %s, %s, %s, %s)"
                " on conflict (tenant_id, line_on, amount, narration, reference) do nothing returning id",
                (tenant, statement, x.line_on, x.amount, x.narration, x.reference),
            ).fetchone()
            new += got is not None
        accepted = accept_claims(conn, tenant)
        propose(conn, tenant)
        row = db.one(
            conn,
            "select count(*) filter (where proposed_payment_id is not null) as proposed,"
            " count(*) filter (where proposed_payment_id is null) as open"
            " from pii.fee_bank_line l where tenant_id = %s"
            " and not exists (select 1 from fee_bank_match m where m.line_id = l.id)",
            (tenant,),
        )
    return {
        "statement_id": str(statement),
        "lines": len(lines),
        "new": new,
        "already": len(lines) - new,
        "unread": unread,
        "proposed": row["proposed"],
        "open": row["open"],
        "accepted": accepted,
    }


def _alert_holds(conn: db.Conn, tenant: db.Id, statement: db.Id, x: BankLine, mine: bool) -> bool:
    rows = conn.execute(
        "select l.narration, l.reference from pii.fee_bank_line l join fee_bank_statement s on s.id = l.statement_id"
        " where l.tenant_id = %s and (s.loaded_by = %s) <> %s and s.id <> %s and l.amount = %s"
        " and abs(l.line_on - %s) <= 1",
        (tenant, ALERT_BY, mine, statement, x.amount, x.line_on),
    )
    xs = (x.narration, x.reference)
    pairs = [(x.reference, o.values()) if mine else (o["reference"], xs) for o in rows]
    return any(len(r.strip()) >= 6 and any(_names(r.strip(), t) for t in ts) for r, ts in pairs)


def _names(ref: str, text: str | None) -> bool:
    """Does `text` name the reference `ref` as a whole word (no letter or digit either side, any case)? A reference
    with no digit ("online", "School fees") names nothing: every narration could hold it (ADR 0227 item 7)."""
    if not text or not any(ch.isdigit() for ch in ref):
        return False
    return re.search(r"(?<![0-9a-z])" + re.escape(ref.lower()) + r"(?![0-9a-z])", text.lower()) is not None


def accept_claims(conn: db.Conn, tenant: db.Id) -> int:
    """ADR 0229: for every open line of the school (no `fee_bank_match`, `proposed_payment_id` null), in (line_on, id)
    order, the claims it names are the school's `submitted` `pii.payment_claim` rows (read `for update`) whose
    btrim(reference) has 6+ characters and `_names(ref, narration)` or `_names(ref, reference)`. Accept only when all
    hold: exactly one claim is named; its amount is the line's; abs(line_on - claim paid_on) <= match_days (the school's
    newest `fee_plan`); no other `pii.fee_bank_line` of the school (open, matched or set aside) names that claim; no
    'transfer' or 'cheque' `fee_payment` of the school with `reverses` null and not reversed holds the same reference
    (btrim, any case), matched or not; and the line's narration and reference name no family reference (`CS-` and six
    hex digits, any case, a whole word) other than the claim's family's ('CS-' and the first six hex digits of its
    family id, upper case). Then `payment_claim_decide(tenant, claim, true, line amount, null, AUTO)` and one
    `fee_bank_match (tenant, line, that payment, matched_by = AUTO)`. → claims accepted. `load` calls it before
    `propose`, inside its transaction, and reports the count as `accepted`."""
    days = db.one(
        conn,
        "select match_days from fee_plan where tenant_id = %s order by starts_on desc, id limit 1",
        (tenant,),
    )["match_days"]
    every = conn.execute(
        "select id, line_on, amount, narration, reference,"
        " (proposed_payment_id is null and not exists (select 1 from fee_bank_match m where m.line_id = l.id)) as open"
        " from pii.fee_bank_line l where tenant_id = %s order by line_on, id",
        (tenant,),
    ).fetchall()
    claims = conn.execute(
        "select id, amount, paid_on, family_id, btrim(reference) as ref from pii.payment_claim"
        " where tenant_id = %s and status = 'submitted' and length(btrim(reference)) >= 6 for update",
        (tenant,),
    ).fetchall()
    named = {
        line["id"]: [
            c for c in claims if _names(c["ref"], line["narration"]) or _names(c["ref"], line["reference"])
        ]
        for line in every
    }
    accepted = 0
    for line in (x for x in every if x["open"]):
        if len(named[line["id"]]) != 1:
            continue
        claim = named[line["id"]][0]
        if (
            claim["amount"] != line["amount"]
            or abs(line["line_on"] - claim["paid_on"]).days > days
            or sum(c["id"] == claim["id"] for n in named.values() for c in n) != 1
        ):
            continue
        own = "CS-" + str(claim["family_id"]).replace("-", "")[:6].upper()
        if any(
            m.upper() != own
            for text in (line["narration"], line["reference"])
            for m in re.findall(
                r"(?<![0-9A-Za-z])CS-[0-9A-Fa-f]{6}(?![0-9A-Za-z])", text or "", re.IGNORECASE
            )
        ):
            continue
        if conn.execute(
            "select 1 from fee_payment p where p.tenant_id = %s and p.route in ('transfer', 'cheque')"
            " and p.reverses is null and not exists (select 1 from fee_payment r where r.reverses = p.id)"
            " and lower(btrim(p.reference)) = lower(%s)",
            (tenant, claim["ref"]),
        ).fetchone():
            continue
        payment = db.one(
            conn,
            "select payment_claim_decide(%s, %s, true, %s, null, %s) as id",
            (tenant, claim["id"], line["amount"], AUTO),
        )["id"]
        conn.execute(
            "insert into fee_bank_match (tenant_id, line_id, payment_id, matched_by) values (%s, %s, %s, %s)",
            (tenant, line["id"], payment, AUTO),
        )
        accepted += 1
    return accepted


AUTO = "Bank line + parent claim (automatic)"


def propose(conn: db.Conn, tenant: db.Id) -> int:
    """For every open line of the school (no `fee_bank_match`, `proposed_payment_id` null), in (line_on, id) order: the
    candidates are standing payments by 'transfer' or 'cheque' of the same amount, with `abs(paid_on - line_on) <=
    match_days` (the school's newest `fee_plan` by `starts_on`), in no `fee_bank_match` and proposed for no other line.
    Exactly one candidate: set `proposed_payment_id`. None or two: leave it for a person. → lines proposed now.

    First, over every open line, before any line takes a payment by its amount: a line whose narration or reference names a
    standing transfer or cheque payment's reference (btrim, 6+ characters with a digit, a whole word, any case, `_names`)
    proposes that payment when it is the only payment so named, its amount is the line's and no other open line has it
    proposed; no day limit (ADR 0227 item 7). Then the amount-and-date rule for the lines still open."""
    days = db.one(
        conn,
        "select match_days from fee_plan where tenant_id = %s order by starts_on desc, id limit 1",
        (tenant,),
    )["match_days"]
    conn.execute(
        "update pii.fee_bank_line set proposed_payment_id = null where id in"
        " (select o.id from pii.fee_bank_line o where o.tenant_id = %s and " + _DEAD + ")",
        (tenant,),
    )
    open_lines = conn.execute(
        "select id, line_on, amount, narration, reference from pii.fee_bank_line l where tenant_id = %s and proposed_payment_id is null"
        " and not exists (select 1 from fee_bank_match m where m.line_id = l.id) order by line_on, id",
        (tenant,),
    ).fetchall()
    proposed = 0
    taken: set = set()  # payments proposed in this run's first pass
    left = []
    # first pass: a line that names a payment's reference, before any line takes that payment by its amount
    for line in open_lines:
        named = [
            p
            for p in conn.execute(
                "select p.id, fee_transfer_amount(p.id) as amount, btrim(p.reference) as ref from fee_payment p where p.tenant_id = %s"
                " and p.route in ('transfer', 'cheque') and "
                + _STANDING
                + " and length(btrim(p.reference)) >= 6"
                " and (strpos(lower(%s), lower(btrim(p.reference))) > 0 or strpos(lower(%s), lower(btrim(p.reference))) > 0)",
                (tenant, line["narration"], line["reference"]),
            ).fetchall()
            if _names(p["ref"], line["narration"]) or _names(p["ref"], line["reference"])
        ]
        if (
            len(named) == 1
            and named[0]["amount"] == line["amount"]
            and named[0]["id"] not in taken
            and not conn.execute(
                "select 1 from pii.fee_bank_line o where o.proposed_payment_id = %s and o.id <> %s and "
                + _UNDECIDED,
                (named[0]["id"], line["id"]),
            ).fetchone()
        ):
            conn.execute(
                "update pii.fee_bank_line set proposed_payment_id = %s where id = %s",
                (named[0]["id"], line["id"]),
            )
            taken.add(named[0]["id"])
            proposed += 1
        else:
            left.append(line)
    for line in left:
        found = conn.execute(
            "select p.id from fee_payment p where p.tenant_id = %s and p.route in ('transfer', 'cheque')"
            " and " + _STANDING + " and fee_transfer_amount(p.id) = %s and abs(p.paid_on - %s) <= %s"
            " and not exists (select 1 from pii.fee_bank_line o where o.proposed_payment_id = p.id and o.id <> %s"
            " and " + _UNDECIDED + ")",
            (tenant, line["amount"], line["line_on"], days, line["id"]),
        ).fetchall()
        if len(found) == 1:
            conn.execute(
                "update pii.fee_bank_line set proposed_payment_id = %s where id = %s",
                (found[0]["id"], line["id"]),
            )
            proposed += 1
    return proposed


def check_bank(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 9: every bank line is matched to one payment of the same amount, set aside with a note, or open
    (listed for a person on SO-bank-tally); no payment is matched to two lines; and the standing transfers and cheques
    dated on or before the last statement's `to_on` with no bank line are counted (listed there too). → `PASS
    bank-tally: <n> lines: <m> matched, <s> set aside, <o> open for a person; <t> recorded transfers with no bank line,
    listed` or FAIL with the count that breaks it."""
    r = db.one(
        conn,
        "select (select count(*) from pii.fee_bank_line where tenant_id = %(t)s) as n,"
        " (select count(*) from fee_bank_match where tenant_id = %(t)s and payment_id is not null) as matched,"
        " (select count(*) from fee_bank_match where tenant_id = %(t)s and payment_id is null) as aside,"
        " (select count(*) from pii.fee_bank_line l where tenant_id = %(t)s"
        "   and not exists (select 1 from fee_bank_match m where m.line_id = l.id)) as open,"
        " (select count(*) from fee_bank_match m join fee_payment p on p.id = m.payment_id"
        "   where m.tenant_id = %(t)s and (p.reverses is not null"
        "   or exists (select 1 from fee_payment r where r.reverses = p.id))) as reversed,"
        " (select count(*) from pii.fee_bank_line o where o.tenant_id = %(t)s and " + _DEAD + ") as dead,"
        " (select count(*) from fee_payment p where p.tenant_id = %(t)s and p.route in ('transfer', 'cheque')"
        "   and " + _STANDING + " and p.paid_on <= (select max(to_on) from fee_bank_statement"
        "   where tenant_id = %(t)s) and not exists (select 1 from pii.fee_bank_line o"
        "   where o.proposed_payment_id = p.id and " + _UNDECIDED + ")) as unlisted",
        {"t": tenant},
    )
    if r["reversed"] or r["dead"]:
        return (
            False,
            f"FAIL bank-tally: {r['reversed']} matches whose payment was reversed,"
            f" {r['dead']} proposals whose payment no longer stands",
        )
    return True, (
        f"PASS bank-tally: {r['n']} lines: {r['matched']} matched, {r['aside']} set aside, {r['open']} open for a"
        f" person; {r['unlisted']} recorded transfers with no bank line, listed"
    )
