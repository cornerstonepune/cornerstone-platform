"""`engine desk check <name>`: each sentence of slice `parent-desk` (scoreboard.json), read from a database.

`loop scoreboard` runs these with `--live`. Each prints one line, `PASS <name>: <counts>` or `FAIL <name>: <counts>`, never
a name, an email, a phone or a parent's words. A check that must try a door (they log reads, or file a request) does it
inside `conn.transaction(force_rollback=True)`, so the live database keeps nothing of the check."""

import datetime as dt
from collections.abc import Callable

import psycopg.errors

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
    with conn.transaction(force_rollback=True):
        phones = conn.execute(
            "select pp.parent_id, pp.phone, count(*) over (partition by pp.phone) as held from pii.parent pp"
            " where pp.tenant_id = %s and pp.phone ~ '^[0-9]{10}$' order by pp.parent_id",
            (tenant,),
        ).fetchall()
        mine = [r for r in phones if r["held"] == 1]
        found = sum(_reaches_own_family(conn, tenant, r["parent_id"], r["phone"]) for r in mine)
    shared = len(phones) - len(mine)
    ok = found == len(mine)
    return ok, (
        f"{_word(ok)} own-family: {len(mine)} parents with a phone, {found} found by it and reaching only their own"
        f" family; {shared} phones shared (they sign in nobody)"
    )


def _word(ok: bool) -> str:
    return "PASS" if ok else "FAIL"


def _reaches_own_family(conn: db.Conn, tenant: db.Id, parent: db.Id, phone: str) -> bool:
    """The phone finds this parent, and the children the parent reaches are the active children of their family."""
    if db.one(conn, "select pii.parent_by_phone(%s, %s) as id", (tenant, phone))["id"] != parent:
        return False
    got = conn.execute("select child_id from pii.parent_children(%s)", (parent,)).fetchall()
    own = conn.execute(
        "select fc.child_id from parent p join family_child fc on fc.family_id = p.family_id"
        " join child c on c.id = fc.child_id and c.active where p.id = %s",
        (parent,),
    ).fetchall()
    return {r["child_id"] for r in got} == {r["child_id"] for r in own} and len(got) == len(own)


def check_parent_account(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 2. For every family with a parent: `pii.parent_account(<any parent of it>)` gives the same owed, paid and
    balance as the view `fee_account` for that family, and balance = owed − paid.
    → `PASS parent-account: <n> families, each the same as the office's account`."""
    families = conn.execute(
        "select distinct on (p.family_id) p.family_id, p.id as parent_id from parent p"
        " where p.tenant_id = %s order by p.family_id, p.id",
        (tenant,),
    ).fetchall()
    same = 0
    for fam in families:
        mine = db.one(conn, "select * from pii.parent_account(%s)", (fam["parent_id"],))
        office = db.one(
            conn, "select owed, paid, balance from fee_account where family_id = %s", (fam["family_id"],)
        )
        if (mine["owed"], mine["paid"], mine["balance"]) == (
            office["owed"],
            office["paid"],
            office["balance"],
        ) and mine["balance"] == mine["owed"] - mine["paid"]:
            same += 1
    ok = same == len(families)
    return (
        ok,
        f"{_word(ok)} parent-account: {len(families)} families, each the same as the office's account"
        + ("" if ok else f" ({len(families) - same} differ)"),
    )


def check_absence_dates(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 3. Inside a rolled-back transaction, with one parent of the school who has an active child: an absence with
    a child and two days in order is filed; an absence with no child, with no days, and with the last day before the
    first is each refused (each try in its own savepoint). And every absence on record has a child and both days in
    order. No parent with a child → FAIL ("no parent to try").
    → `PASS absence-dates: filed with dates; 3 of 3 without them refused; <n> absences on record, each with its child and days`."""
    with conn.transaction(force_rollback=True):
        who = conn.execute(
            "select p.id as parent_id, fc.child_id from parent p join family_child fc on fc.family_id = p.family_id"
            " join child c on c.id = fc.child_id and c.active where p.tenant_id = %s"
            " order by p.id, fc.child_id limit 1",
            (tenant,),
        ).fetchone()
        if who is None:
            return False, "FAIL absence-dates: no parent to try"
        filed = _tries(conn, who["parent_id"], who["child_id"])
        bad = db.one(
            conn,
            "select count(*) as n from pii.parent_request where tenant_id = %s and kind = 'absence'"
            " and not (child_id is not null and absent_from <= absent_to)",
            (tenant,),
        )["n"]
        total = db.one(
            conn,
            "select count(*) as n from pii.parent_request where tenant_id = %s and kind = 'absence'",
            (tenant,),
        )["n"]
    ok = filed[0] and filed[1] == 3 and bad == 0
    return ok, (
        f"{_word(ok)} absence-dates: {'filed' if filed[0] else 'not filed'} with dates; {filed[1]} of 3 without them"
        f" refused; {total} absences on record, "
        + ("each with its child and days" if bad == 0 else f"{bad} without their child or days in order")
    )


def _tries(conn: db.Conn, parent: db.Id, child: db.Id) -> tuple[bool, int]:
    """→ (an absence with child and days in order was filed, how many of the three bad ones were refused)."""
    d1, d2 = dt.date(2027, 1, 4), dt.date(2027, 1, 5)
    try:
        with conn.transaction():
            _file(conn, parent, child, "absence", d1, d2)
    except psycopg.errors.CheckViolation:
        return False, 0
    refused = 0
    for kid, a, b in ((None, d1, d2), (child, None, None), (child, d2, d1)):
        try:
            with conn.transaction():
                _file(conn, parent, kid, "absence", a, b)
        except psycopg.errors.CheckViolation:
            refused += 1
    return True, refused


def _file(conn: db.Conn, parent: db.Id, child, kind: str, a, b) -> None:
    conn.execute(
        "select pii.file_parent_request(%s, %s, %s, 'check', %s, %s, 'outside')", (parent, child, kind, a, b)
    )


def check_concern_grievance(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 4. Inside a rolled-back transaction, one parent of the school files a concern and a grievance (no child),
    and both come back from `pii.parent_requests(parent)`. No parent → FAIL ("no parent to try").
    → `PASS concern-grievance: a concern and a grievance filed and read back (rolled back)`."""
    with conn.transaction(force_rollback=True):
        parent = conn.execute(
            "select id from parent where tenant_id = %s order by id limit 1", (tenant,)
        ).fetchone()
        if parent is None:
            return False, "FAIL concern-grievance: no parent to try"
        for kind in ("concern", "grievance"):
            _file(conn, parent["id"], None, kind, None, None)
        back = {r["kind"] for r in conn.execute("select kind from pii.parent_requests(%s)", (parent["id"],))}
    ok = {"concern", "grievance"} <= back
    return ok, (
        f"{_word(ok)} concern-grievance: a concern and a grievance "
        + ("filed and read back (rolled back)" if ok else "filed but not all read back (rolled back)")
    )


# The day the WhatsApp desk was decided (ADR 0147, 7 Dec 2026, India time). A page request from before it had no
# desk to land in; every one from this day on must have its chat.
CHAT_SINCE = "2026-12-07 00:00+05:30"


def check_chat_linked(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 5. Every `pii.parent_request` of the school with channel 'page' and `created_at >= CHAT_SINCE` has a
    `parent_request_chat` row (its `request_id`) whose `tenant_id` is the request's. Requests with channel 'outside'
    (they came from the desk itself) and older ones are not counted. Counts only; nothing is filed.
    → `PASS chat-linked: <n> requests sent from the page, each in a chat on the desk`
    (FAIL: `FAIL chat-linked: <n> requests sent from the page, <k> in no chat on the desk`)."""
    n, k = db.one(
        conn,
        "select count(*) as n, count(*) filter (where c.request_id is null) as k from pii.parent_request r"
        " left join parent_request_chat c on c.request_id = r.id and c.tenant_id = r.tenant_id"
        " where r.tenant_id = %s and r.channel = 'page' and r.created_at >= %s::timestamptz",
        (tenant, CHAT_SINCE),
    ).values()
    if k == 0:
        return True, f"PASS chat-linked: {n} requests sent from the page, each in a chat on the desk"
    return False, f"FAIL chat-linked: {n} requests sent from the page, {k} in no chat on the desk"


def check_routed(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Line 6, the platform's half (the labels and the assignment are Chatwoot's, outside the database): a chat is
    routed by `pii.parent_class(parent)`. For every parent of the school, each row it returns is an active child of
    that parent's family; count the distinct children, and those whose `class_id` is empty (no open enrolment).
    PASS when every such child has a class (a school with no family with a parent passes with 0).
    → `PASS routed: <n> active children of families with a parent, each with a class to route by`
    (FAIL: `FAIL routed: <n> active children of families with a parent, <k> with no class to route by`)."""
    n, k = db.one(
        conn,
        "select count(distinct r.child_id) as n, count(distinct r.child_id) filter (where r.class_id is null) as k"
        " from parent p cross join lateral pii.parent_class(p.id) r where p.tenant_id = %s",
        (tenant,),
    ).values()
    if k == 0:
        return (
            True,
            f"PASS routed: {n} active children of families with a parent, each with a class to route by",
        )
    return False, f"FAIL routed: {n} active children of families with a parent, {k} with no class to route by"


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
    with conn.transaction(force_rollback=True):
        everyone = {
            r["parent_id"]
            for r in conn.execute(
                "select distinct p.id as parent_id from parent p join pii.parent pp on pp.parent_id = p.id"
                " join family_child fc on fc.family_id = p.family_id join child c on c.id = fc.child_id and c.active"
                " where p.tenant_id = %s and pp.phone is not null",
                (tenant,),
            )
        }
        staff = conn.execute(
            "select id from staff where tenant_id = %s and active order by id", (tenant,)
        ).fetchall()
        seen = [_ticket_view(conn, s["id"], everyone) for s in staff]
    educators = [v for v in seen if v == "own" or v == "other"]
    wide = [v for v in seen if v in ("all", "missed")]
    bad, missed = educators.count("other"), wide.count("missed")
    ok = bad == 0 and missed == 0 and len(wide) > 0
    return ok, (
        f"{_word(ok)} ticket-readers: {educators.count('own') + bad} class educators tried, each saw only their own"
        f" class's children; {len(wide)} with the whole school's reach saw all {len(everyone)} parents"
        + (
            ""
            if ok
            else f" ({bad} educators saw another class's child; {missed} with the whole school's reach missed a parent)"
        )
    )


def _ticket_view(conn: db.Conn, staff: db.Id, everyone: set) -> str:
    """Signs in as `staff` the way the website does → 'own' (a class educator saw only their class), 'other' (saw
    another class's child), 'all' (whole school's reach saw every parent), 'missed' (it did not), or '' (neither)."""
    with conn.transaction(force_rollback=True):
        conn.execute("set local role app_web")
        conn.execute("select set_config('app.staff_id', %s, true)", (str(staff),))
        reach = db.one(conn, "select public.my_reach('children') as r", ())["r"]
        classes = db.one(conn, "select public.my_ids('children', 'class') as ids", ())["ids"]
        if reach == "all":
            got = {
                r["parent_id"]
                for r in conn.execute("select parent_id from pii.my_ticket_parents('desk check')")
            }
            return "all" if got == everyone else "missed"
        if reach != "own" or not classes:
            return ""
        mine = set(db.one(conn, "select public.my_ids('children', 'child') as ids", ())["ids"] or [])
        got = {
            r["child_id"] for r in conn.execute("select child_id from pii.my_ticket_parents('desk check')")
        }
        return "own" if got <= mine else "other"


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
