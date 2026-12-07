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
    """Line 1 (ADR 0147: the WhatsApp link opens the family of the phone it was sent to). Inside
    `conn.transaction(force_rollback=True)` (`pii.parent_children` logs each read), for every parent of the school whose
    `pii.parent.phone` is 10 digits and held by no other parent of the school: `pii.parent_by_phone(tenant, phone)`
    gives exactly that parent, and the child ids `pii.parent_children(parent)` returns are exactly the active children
    (`child.active`) in `family_child` of that parent's family. A phone two or more parents hold is only counted (the
    sign-in refuses it, so it opens nobody's page; today `pii_parent_phone_idx` keeps each phone to one parent). PASS when every parent tried is found by their phone and reaches
    their own family's children and no other child.
    → `PASS own-family: <n> parents with a phone, <m> found by it and reaching only their own family; <k> phones shared (they sign in nobody)`
    (FAIL: the same counts, `m` < `n`)."""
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


# The day the WhatsApp desk was decided (ADR 0147, 7 Dec 2026, India time). A page request from before it had no
# desk to land in; every one from this day on must have its chat.
CHAT_SINCE = "2026-12-07 00:00+05:30"


def check_chat_linked(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 5. Every `pii.parent_request` of the school with channel 'page' and `created_at >= CHAT_SINCE` has a
    `parent_request_chat` row (its `request_id`) whose `tenant_id` is the request's. Requests with channel 'outside'
    (they came from the desk itself) and older ones are not counted. Counts only; nothing is filed.
    → `PASS chat-linked: <n> requests sent from the page, each in a chat on the desk`
    (FAIL: `FAIL chat-linked: <n> requests sent from the page, <k> in no chat on the desk`)."""
    raise NotImplementedError


def check_routed(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 6, the platform's half (the labels and the assignment are Chatwoot's, outside the database): a chat is
    routed by `pii.parent_class(parent)`. For every parent of the school, each row it returns is an active child of
    that parent's family; count the distinct children, and those whose `class_id` is empty (no open enrolment).
    PASS when every such child has a class (a school with no family with a parent passes with 0).
    → `PASS routed: <n> active children of families with a parent, each with a class to route by`
    (FAIL: `FAIL routed: <n> active children of families with a parent, <k> with no class to route by`)."""
    raise NotImplementedError


def check_ticket_readers(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 7 (ADR 0147 items 10 and 15: a desk chat is seen by its class label, never by a parent's phone). Inside
    `conn.transaction(force_rollback=True)`, each active member of staff of the school is signed in the way the website
    does it (`set local role app_web`; `set_config('app.staff_id', <their staff id>, true)`), each in a savepoint of
    its own, and read: `my_reach('children')`, `my_ids('children', 'class')` and the one row
    `(all_classes, class_ids)` of `pii.my_ticket_classes()`.
    - a member with the whole school's reach (`my_reach` is 'all': coordinator, principal, office) is tried: it holds
      when `all_classes` is true, else it is "missed" (a chat must reach the coordinator and the principal);
    - a class educator (`my_reach` is 'own' and `my_ids('children', 'class')` is not empty) is tried: it holds when
      `all_classes` is false, `class_ids` is not empty and every id in it is in `my_ids('children', 'class')`, else it
      is "other" (sees another class's chats, or all of them);
    - anyone else is not tried.
    PASS when no educator is "other", nobody is "missed" and at least one member with the whole school's reach was
    tried (0 educators tried passes: an empty school breaks nothing). No parent, phone or name is read, and nothing is
    written to `access_log`.
    → `PASS ticket-readers: <e> class educators tried, each sees only their own classes' chats; <w> with the whole school's reach see every class`
    (FAIL: `FAIL ticket-readers: ` and the same words and counts, then
    ` (<b> educators see another class's chats; <m> with the whole school's reach do not see every class)`)."""
    raise NotImplementedError


# name → the check, in the order of the seven sentences. The names are scoreboard.json's.
CHECKS: dict[str, Check] = {
    "own-family": check_own_family,
    "parent-account": check_parent_account,
    "absence-dates": check_absence_dates,
    "concern-grievance": check_concern_grievance,
    "chat-linked": check_chat_linked,
    "routed": check_routed,
    "ticket-readers": check_ticket_readers,
}
NAMES = tuple(CHECKS)


def run(conn: db.Conn, name: str) -> tuple[bool, str]:
    """→ (passed, the line to print) for the check called `name`, for the school `db.tenant_slug()` names; an unknown
    name raises KeyError."""
    check = CHECKS[name]
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    return check(conn, tenant)
