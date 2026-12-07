"""Payments: the pay-in-full benefit, and the checks of a family's account, reversals and cheques (ADR 0144).

The office records payments on the website (SO-fee-desk, SO-fees) as new `fee_payment` rows. The database itself keeps
money from being edited (migration 20270226090000): no row of `fee_charge`, `fee_payment` or `fee_cheque_event` is ever
updated or deleted; a reversal is the exact opposite of one line, once; a bounced cheque writes its own reversal. A
payment "stands" when it is not a reversal and no reversal points at it."""

from typing import TypedDict

from engine.core import db

PAY_IN_FULL = "pay_in_full"


class Counts(TypedDict):
    families: int  # families with live charges in the plan
    granted: int  # families given the pay-in-full benefit by this run
    already: int  # families that had it
    not_paid: int  # families whose standing payments by the 1st instalment's date fall short
    lines: int  # benefit lines added


def pay_in_full(conn: db.Conn, year_label: str, *, by: str, dry_run: bool = False) -> Counts:
    """The pay-in-full benefit (sheet: "5% off if the 1st and 2nd instalments are paid together"; ADR 0142: the whole
    year paid by the 1st instalment's due date). Run by the office after that date; one transaction, rolled back when
    `dry_run`. `due1` = the `due_on` of the plan's first share instalment (lowest `seq` with a `share`).

    Per family with live charges in the plan (a live line: not a reversal, and no reversal points at it):
    - a family with a live pay-in-full line is `already`;
    - each charged child's `pif` = `capped(cap, sibling, benefit(annual fee, pay_in_full_percent))[1]`, where `sibling`
      is minus the child's live sibling line (0 when none);
    - the family qualifies when the sum of its standing payments with `paid_on <= due1` is at least the sum of its live
      charges in the plan minus the sum of the `pif`s;
    - qualifying: one line per child with `pif > 0`: kind 'benefit', benefit 'pay_in_full', label 'Pay-in-full
      benefit', amount `-pif`, due `due1`, recorded_by `by`. Else `not_paid += 1`.
    Prints nothing."""
    raise NotImplementedError


def check_balance(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 1: every family with a child charged in a plan has a `fee_account` row, and for every row
    `balance = owed - paid`, `owed` = the sum of its `fee_charge` amounts and `paid` = the sum of its `fee_payment`
    amounts (recomputed here from the two tables, not taken from the view). → `PASS account-balance: <n> families, owed
    <rupees>, paid <rupees>, balance <rupees>` or FAIL with the families that disagree (by count, never a name)."""
    raise NotImplementedError


def check_never_changed(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 8: the append-only triggers `fee_charge_append_only` and `fee_payment_append_only` are in place
    (`pg_trigger`), neither `app_web` nor `app_engine` may UPDATE or DELETE either table (`has_table_privilege`), and
    every reversal is the exact opposite of the one line it names, of the same family. → `PASS payments-never-changed:
    <n> payments, <r> reversed by a new line, none edited` or FAIL saying which part broke."""
    raise NotImplementedError


def check_cheques(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 10: every bounced cheque (`fee_cheque_event.event = 'bounced'`) has exactly one reversal of its
    payment (amount = minus the cheque's), and every cheque payment has at most one event. → `PASS cheques: <n>
    recorded, <c> cleared, <b> bounced and back on the balance, <w> waiting` or FAIL with the count."""
    raise NotImplementedError


def check_pay_in_full(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 5: every live pay-in-full line is at most `benefit(annual fee, pay_in_full_percent)` of its child,
    and its family's standing payments dated on or before `due1` cover all its live charges in the plan (the benefit
    included). → `PASS pay-in-full: <n> families paid in full, each benefit on the annual fee` or FAIL with the count."""
    raise NotImplementedError
