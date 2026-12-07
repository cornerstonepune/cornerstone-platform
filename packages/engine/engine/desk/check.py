"""`engine desk check <name>`: each sentence of slice `parent-desk` (scoreboard.json), read from a database.

`loop scoreboard` runs these with `--live`. Each prints one line, `PASS <name>: <counts>` or `FAIL <name>: <counts>`, never
a name, an email, a phone or a parent's words. A check that must try a door (they log reads, or file a request) does it
inside `conn.transaction(force_rollback=True)`, so the live database keeps nothing of the check."""

from collections.abc import Callable

from engine.core import db
from engine.family.check import LIVE_ENV, url

__all__ = ["CHECKS", "LIVE_ENV", "NAMES", "run", "url"]

Check = Callable[[db.Conn, db.Id], tuple[bool, str]]


def check_own_family(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 1. Inside a rolled-back transaction, for every parent of the school whose email no other parent holds:
    the child ids `pii.parent_children(parent)` returns are exactly the active children in `family_child` of that
    parent's family. PASS when no parent reaches a child of another family, nor misses one of their own.
    → `PASS own-family: <n> parents with an email, <m> reached only their own family; <k> emails shared (they sign in nobody)`."""
    raise NotImplementedError


def check_parent_account(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 2. For every family with a parent: `pii.parent_account(<any parent of it>)` gives the same owed, paid and
    balance as the view `fee_account` for that family, and balance = owed − paid.
    → `PASS parent-account: <n> families, each the same as the office's account`."""
    raise NotImplementedError


def check_absence_dates(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 3. Inside a rolled-back transaction, with one parent of the school who has an active child: an absence with
    a child and two days in order is filed; an absence with no child, with no days, and with the last day before the
    first is each refused (each try in its own savepoint). And every absence on record has a child and both days in
    order. No parent with a child → FAIL ("no parent to try").
    → `PASS absence-dates: filed with dates; 3 of 3 without them refused; <n> absences on record, each with its child and days`."""
    raise NotImplementedError


def check_concern_grievance(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 4. Inside a rolled-back transaction, one parent of the school files a concern and a grievance (no child),
    and both come back from `pii.parent_requests(parent)`. No parent → FAIL ("no parent to try").
    → `PASS concern-grievance: a concern and a grievance filed and read back (rolled back)`."""
    raise NotImplementedError


def check_one_list(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 5. Every `pii.parent_request` of the school: its family is its sender's family (`parent.family_id`), its
    child (when it has one) is in that family (`family_child`), and it is answered (answer, answered_by and
    answered_at all set) or waiting (all three empty).
    → `PASS one-list: <n> requests (<w> waiting, <a> answered), each with its sender, family and child`."""
    raise NotImplementedError


def check_answer_shows(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 6. Every answered request of the school comes back from `pii.parent_requests(<its sender>)` with the same
    answer and answered_at.
    → `PASS answer-shows: <a> answered, every one on its sender's page`."""
    raise NotImplementedError


def check_grievance_readers(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 7. The school has at least one `parent_request_reader` row of kind 'grievance'; no reader role is an
    educator's (a `role` whose `access_group` is not 'everything', or whose code contains 'educator'); and the website
    has no grant on the table itself (`has_table_privilege('app_web', 'pii.parent_request', 'select')` is false, when
    the role app_web exists).
    → `PASS grievance-readers: <n> roles may read a grievance, none an educator's; the website cannot read the table`."""
    raise NotImplementedError


# name → the check, in the order of the seven sentences. The names are scoreboard.json's.
CHECKS: dict[str, Check] = {
    "own-family": check_own_family,
    "parent-account": check_parent_account,
    "absence-dates": check_absence_dates,
    "concern-grievance": check_concern_grievance,
    "one-list": check_one_list,
    "answer-shows": check_answer_shows,
    "grievance-readers": check_grievance_readers,
}
NAMES = tuple(CHECKS)


def run(conn: db.Conn, name: str) -> tuple[bool, str]:
    """→ (passed, the line to print) for the check called `name`, for the school `db.tenant_slug()` names; an unknown
    name raises KeyError."""
    check = CHECKS[name]
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    return check(conn, tenant)
