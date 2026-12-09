"""`engine fees check <name>`: each sentence of slices `fee-account` and `care` (scoreboard.json), read from a database.

`loop scoreboard` runs these with `--live`. Each prints one line, `PASS <name>: <counts>` or `FAIL <name>: <counts>`,
never a name of a person. The checks themselves live beside the code they check."""

from collections.abc import Callable

from engine.core import db
from engine.family.check import LIVE_ENV, url
from engine.fees import care, charges, ledger, plan, tally

__all__ = ["CHECKS", "LIVE_ENV", "NAMES", "run", "url"]

# name → the check, in the order of the sentences. The names are scoreboard.json's. SO-care (ADR 0159): care-charged,
# claims-paid-once; fee years (ADR 0161): year-balance.
CHECKS: dict[str, Callable[[db.Conn, db.Id], tuple[bool, str]]] = {
    "account-balance": ledger.check_balance,
    "worked-examples": plan.check_examples,
    "one-time-once": charges.check_one_time,
    "sibling-younger": charges.check_sibling,
    "pay-in-full": ledger.check_pay_in_full,
    "benefit-cap": charges.check_cap,
    "part-year": charges.check_part_year,
    "payments-never-changed": ledger.check_never_changed,
    "bank-tally": tally.check_bank,
    "cheques": ledger.check_cheques,
    "care-charged": care.check_charged,
    "claims-paid-once": care.check_claims,
    "year-balance": ledger.check_year_balance,
}
NAMES = tuple(CHECKS)


def run(conn: db.Conn, name: str) -> tuple[bool, str]:
    """→ (passed, the line to print) for the check called `name`, for the school `db.tenant_slug()` names; an unknown
    name raises KeyError."""
    check = CHECKS[name]
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    return check(conn, tenant)
