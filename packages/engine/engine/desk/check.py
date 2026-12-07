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
    order: both counts (`<n>` and the ones without their child or days) are read before the check files anything, so
    they are the school's own absences, never the check's. No parent with a child → FAIL ("no parent to try").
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
    """Line 7 (ADR 0147 items 10, 15 and 17: a desk chat is seen by its class label, never by a parent's phone, and
    only a reader sees every class). Inside `conn.transaction(force_rollback=True)`:
    - the school's readers, read as the engine before anyone is signed in: the active members of staff of the school
      holding, on the school's day, a grant (`staff_role_grant`) of a role listed in `desk_reader` for the school. The
      school's day is `(now() at time zone <the school's config 'school.time_zone', a JSON string>)::date`, as
      `internal.school_day` reads it; a grant holds when `valid_from <= day` and (`valid_to` is null or `valid_to > day`).
    - then each active member of staff of the school is signed in the way the website does it (`set local role
      app_web`; `set_config('app.staff_id', <their staff id>, true)`), each in a savepoint of its own, and reads
      `my_ids('children', 'class')` (the classes they teach) and the one row `(all_classes, class_ids)` of
      `pii.my_ticket_classes()`:
      - a reader holds when `all_classes` is true, else it is "missed" (a chat must reach the coordinator and the
        principal);
      - anyone else holds when `all_classes` is false and `class_ids`, as a set, is exactly the classes they teach;
        else it is "other" (sees every class, or a class they do not teach, or misses one of theirs).
    PASS when nobody is "missed" or "other" and at least one reader was tried. No parent, phone or name is read, and
    nothing is written to `access_log`.
    → `PASS ticket-readers: <r> readers tried, each sees every class; <e> others tried, each sees only the classes they teach`
    (FAIL: `FAIL ticket-readers: ` and the same words and counts, then
    ` (<m> readers do not see every class; <b> others see a class they do not teach or miss one of theirs)`)."""
    with conn.transaction(force_rollback=True):
        readers = {
            r["staff_id"]
            for r in conn.execute(
                "select g.staff_id from staff_role_grant g join staff s on s.id = g.staff_id"
                " join desk_reader d on d.tenant_id = g.tenant_id and d.role_code = g.role_code"
                " where g.tenant_id = %s and s.active and g.valid_from <= (now() at time zone"
                " (select value #>> '{}' from config where tenant_id = %s and key = 'school.time_zone'))::date"
                " and (g.valid_to is null or g.valid_to > (now() at time zone"
                " (select value #>> '{}' from config where tenant_id = %s and key = 'school.time_zone'))::date)",
                (tenant, tenant, tenant),
            ).fetchall()
        }
        staff = conn.execute(
            "select id from staff where tenant_id = %s and active order by id", (tenant,)
        ).fetchall()
        seen = [(s["id"] in readers, _ticket_view(conn, s["id"], s["id"] in readers)) for s in staff]
    r = [ok for is_reader, ok in seen if is_reader]
    e = [ok for is_reader, ok in seen if not is_reader]
    missed, bad = r.count(False), e.count(False)
    ok = missed == 0 and bad == 0 and len(r) > 0
    return ok, (
        f"{_word(ok)} ticket-readers: {len(r)} readers tried, each sees every class; {len(e)} others tried,"
        " each sees only the classes they teach"
        + (
            ""
            if ok
            else f" ({missed} readers do not see every class; {bad} others see a class they do not teach or miss one of theirs)"
        )
    )


def _ticket_view(conn: db.Conn, staff: db.Id, reader: bool) -> bool:
    """Signs in as `staff` the way the website does and reads `pii.my_ticket_classes()` → whether they see what they
    should: every class for a reader, exactly the classes they teach for anyone else."""
    with conn.transaction(force_rollback=True):
        conn.execute("set local role app_web")
        conn.execute("select set_config('app.staff_id', %s, true)", (str(staff),))
        classes = set(db.one(conn, "select public.my_ids('children', 'class') as ids", ())["ids"] or [])
        row = db.one(conn, "select all_classes, class_ids from pii.my_ticket_classes()", ())
        if reader:
            return bool(row["all_classes"])
        return not row["all_classes"] and set(row["class_ids"] or []) == classes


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
