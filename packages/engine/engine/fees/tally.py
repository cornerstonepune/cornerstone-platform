"""The bank statement tally: read a statement the office downloaded, keep its money-in lines, and propose the one
recorded payment each line is (ADR 0142: proposed when amount and date agree; a person confirms on SO-bank-tally).

A line's narration carries payers' names: lines live in `pii.fee_bank_line` and are never printed or logged. A
standing payment: not a reversal and no reversal points at it."""

import re
from typing import TypedDict

from engine.core import db
from engine.fees.statement import BankLine, Statement, read_account, read_statement

ALERT_BY = "Bank alert e-mail (automatic)"  # loaded_by of the alert reader (alerts.BY)


class Loaded(TypedDict):
    statement_id: str
    lines: int  # money-in lines read from the file
    new: int  # lines not seen in an earlier upload
    already: int  # lines an earlier upload already holds
    unread: int  # rows below the headings with money in but a date or amount that does not read
    proposed: int  # open lines that now have a proposed payment
    open: int  # lines still waiting for a person (no match, not set aside)
    accepted: int  # parents' claims this load accepted by itself (ADR 0229)
    out: int  # payments out read from the file, when it is of a named account (ADR 0310)
    out_new: int  # of those, not seen in an earlier upload


# A payment a bank line may still be matched to: not a reversal, not reversed, in no match, and not a part of another (ADR 0296).
_STANDING = (
    "p.reverses is null and p.part_of is null and not exists (select 1 from fee_payment r where r.reverses = p.id)"
    " and not exists (select 1 from fee_bank_match m where m.payment_id = p.id)"
)
# A line with no match: the person has not decided it.
_UNDECIDED = "not exists (select 1 from fee_bank_match m2 where m2.line_id = o.id)"
# What a line's standing payments add up to (ADR 0312); null when it has none. A match whose payment was reversed no longer counts.
_FOUND = (
    "(select sum(fee_transfer_amount(f.payment_id)) from fee_bank_match f where f.line_id = l.id and f.payment_id is not null"
    " and not exists (select 1 from fee_payment r where r.reverses = f.payment_id))"
)
# Lines whose proposed payment no longer stands (reversed, or matched to another line).
_DEAD = (
    "o.proposed_payment_id is not null and " + _UNDECIDED + " and not exists"
    " (select 1 from fee_payment p where p.id = o.proposed_payment_id and " + _STANDING + ")"
)


def load(conn: db.Conn, file_name: str, text: str, *, by: str, account: str | None = None) -> Loaded:
    """Store one uploaded statement and propose payments, in one transaction. The school is `db.tenant_slug()`'s.
    `read_statement(text)`; a `fee_bank_statement` row (file_name, from_on/to_on = the first and last line dates,
    loaded_by = `by`); each line into `pii.fee_bank_line` with `on conflict (tenant_id, line_on, amount, narration,
    reference) do nothing` (`already` when it was there). Then `propose(conn, tenant)`."""
    if account is None:
        if conn.execute(
            "select 1 from pii.bank_account a join tenant t on t.id = a.tenant_id where t.slug = %s",
            (db.tenant_slug(),),
        ).fetchone():
            raise ValueError("choose the bank account this statement is of")
        return store(conn, file_name, *read_statement(text), by=by)
    whole = read_account(text)
    row = conn.execute(
        "select a.id, a.name, a.last4 from pii.bank_account a join tenant t on t.id = a.tenant_id and t.slug = %s where a.id = %s",
        (db.tenant_slug(), account),
    ).fetchone()
    if row is None:
        raise ValueError("choose the bank account this statement is of")
    if whole.last4 is None:
        raise ValueError(
            "this file does not say which account it is of: upload it as the bank gives it, with the rows above the"
            f" headings, or add a first row that says Account Number XXXXX{row['last4']}"
        )
    if whole.last4 != row["last4"]:
        raise ValueError(
            f"this file is of an account ending {whole.last4}, not {row['name']} ({row['last4']})"
        )
    return store(conn, file_name, whole.came_in, 0, by=by, account=row["id"], whole=whole)


def store(
    conn: db.Conn,
    file_name: str,
    lines: list[BankLine],
    unread: int,
    *,
    by: str,
    account: db.Id | None = None,
    whole: Statement | None = None,
) -> Loaded:
    """`load`'s writing half, shared with the bank's alert e-mails (ADR 0231 item 4): one transaction, one
    `fee_bank_statement` (file_name, from_on/to_on = the first and last line dates, loaded_by = `by`), each line into
    `pii.fee_bank_line` (`on conflict ... do nothing`; `already` when it was there), then `accept_claims` and `propose`.

    ADR 0231 item 5, both ways: a line is also `already`, and not stored, when the school holds a line of the other
    source (an alert line for an upload, an uploaded line for an alert: `fee_bank_statement.loaded_by` = `alerts.BY` or
    not) with the same amount and `line_on` at most one day apart, where the alert line's reference (6+ characters
    after trimming, with a digit) is named by the other line's narration or reference.

    With an account (`whole`, ADR 0310): the same line twice in the file is two lines (`nth`); a line held before the
    account was said, or first heard of by e-mail, takes the account and is not stored again; the payments out go to
    `pii.bank_out`, which only founders read; the statement keeps the bank's balance either side."""
    new = out_new = 0
    went_out = whole.went_out if whole else []
    with conn.transaction():
        tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        dates = [x.line_on for x in [*lines, *went_out]]
        statement = db.one(
            conn,
            "insert into fee_bank_statement (tenant_id, file_name, from_on, to_on, loaded_by, account_id, opens, closes)"
            " values (%s, %s, %s, %s, %s, %s, %s, %s) returning id",
            (
                tenant,
                file_name,
                min(dates, default=None),
                max(dates, default=None),
                by,
                account,
                whole.opens if whole else None,
                whole.closes if whole else None,
            ),
        )["id"]
        for x, nth in _nth(lines, account is not None):
            held = _alert_holds(conn, tenant, statement, x, by == ALERT_BY) or _said_before(
                conn, tenant, x, account is None
            )
            if held:
                if account:
                    conn.execute(
                        "update pii.fee_bank_line set account_id = %s, nth = %s where id = %s and account_id is null",
                        (account, nth, held),
                    )
                continue
            got = conn.execute(
                "insert into pii.fee_bank_line (tenant_id, statement_id, account_id, line_on, amount, narration, reference, nth)"
                " values (%s, %s, %s, %s, %s, %s, %s, %s)"
                " on conflict (tenant_id, account_id, line_on, amount, narration, reference, nth) do nothing returning id",
                (tenant, statement, account, x.line_on, x.amount, x.narration, x.reference, nth),
            ).fetchone()
            new += got is not None
        for x, nth in _nth(went_out, True):
            got = conn.execute(
                "insert into pii.bank_out (tenant_id, statement_id, account_id, line_on, amount, narration, reference, nth)"
                " values (%s, %s, %s, %s, %s, %s, %s, %s)"
                " on conflict (account_id, line_on, amount, narration, reference, nth) do nothing returning id",
                (tenant, statement, account, x.line_on, x.amount, x.narration, x.reference, nth),
            ).fetchone()
            out_new += got is not None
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
        "out": len(went_out),
        "out_new": out_new,
    }


def _nth(lines: list[BankLine], count: bool) -> list[tuple[BankLine, int]]:
    """Each line with which of its twins in the file it is, 1 when twins are not counted (no account said)."""
    seen: dict[BankLine, int] = {}
    found = []
    for x in lines:
        seen[x] = seen.get(x, 0) + 1 if count else 1
        found.append((x, seen[x]))
    return found


def _said_before(conn: db.Conn, tenant: db.Id, x: BankLine, named: bool) -> db.Id | None:
    """The same line held under an account (`named`: this load names none), or under none (this one names it)."""
    row = conn.execute(
        "select id from pii.fee_bank_line where tenant_id = %s and (account_id is not null) = %s"
        " and (line_on, amount, narration, reference) = (%s, %s, %s, %s) order by created_at, id limit 1",
        (tenant, named, x.line_on, x.amount, x.narration, x.reference),
    ).fetchone()
    return row["id"] if row else None


def _alert_holds(conn: db.Conn, tenant: db.Id, statement: db.Id, x: BankLine, mine: bool) -> db.Id | None:
    rows = conn.execute(
        "select l.id, l.narration, l.reference from pii.fee_bank_line l join fee_bank_statement s on s.id = l.statement_id"
        " where l.tenant_id = %s and (s.loaded_by = %s) <> %s and s.id <> %s and l.amount = %s"
        " and abs(l.line_on - %s) <= 1",
        (tenant, ALERT_BY, mine, statement, x.amount, x.line_on),
    )
    xs = (x.narration, x.reference)
    for o in rows:
        ref, texts = (x.reference, (o["narration"], o["reference"])) if mine else (o["reference"], xs)
        if len(ref.strip()) >= 6 and any(_names(ref.strip(), t) for t in texts):
            return o["id"]
    return None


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
    """Scoreboard line 9: every bank line is matched to the payments that add up to it, set aside with a note, or open
    (listed for a person on SO-bank-tally); no payment is matched to two lines; and the standing transfers and cheques
    dated on or before the last statement's `to_on` with no bank line are counted (listed there too). → `PASS
    bank-tally: <n> lines: <m> matched, <s> set aside, <o> open for a person; <t> recorded transfers with no bank line,
    listed` or FAIL with the count that breaks it."""
    r = db.one(
        conn,
        "select (select count(*) from pii.fee_bank_line where tenant_id = %(t)s) as n,"
        " (select count(*) from pii.fee_bank_line l where tenant_id = %(t)s and "
        + _FOUND
        + " is not null) as matched,"
        " (select count(*) from fee_bank_match a where tenant_id = %(t)s and payment_id is null"
        "   and not exists (select 1 from fee_bank_match f where f.line_id = a.line_id and f.payment_id is not null"
        "   and not exists (select 1 from fee_payment r where r.reverses = f.payment_id))) as aside,"
        " (select count(*) from pii.fee_bank_line l where tenant_id = %(t)s"
        "   and not exists (select 1 from fee_bank_match m where m.line_id = l.id)) as open,"
        " (select count(*) from fee_bank_match m join pii.fee_bank_line l on l.id = m.line_id"
        "   join fee_payment r on r.reverses = m.payment_id where m.tenant_id = %(t)s and "
        + _FOUND
        + " is distinct from l.amount"
        "   and not exists (select 1 from fee_bank_match a where a.line_id = l.id and a.payment_id is null)) as reversed,"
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
