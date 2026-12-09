"""`engine family check <name>`: each sentence of slice `family-record` (scoreboard.json), read from a database.

`loop scoreboard` runs these with `--live`: a line is LIVE only when its check reads the live database and passes. Each
prints one line, `PASS <name>: <counts>` or `FAIL <name>: <counts>`, never a name of a person."""

import os
from collections.abc import Callable
from typing import LiteralString
from urllib.parse import urlparse

from engine.core import db
from engine.family import tidy

LIVE_ENV = "LIVE_DATABASE_URL"

# name → the check: (passed, the counts it read, in words). The names are scoreboard.json's.
CHECKS: dict[str, Callable[[db.Conn], tuple[bool, str]]] = {}
NAMES = ("one-family", "parent-phone", "siblings-linked", "next-year", "exceptions-listed", "records")


def url(live: bool, given: str | None) -> str:
    """The database to read. `live`: the address in LIVE_DATABASE_URL, refused (RuntimeError) when it is unset or names
    this machine (127.0.0.1, localhost): a local copy must never pass for live. Else `given`, else DATABASE_URL."""
    if not live:
        return given or db.dsn()
    live_url = os.environ.get(LIVE_ENV, "").strip()
    if not live_url or urlparse(live_url).hostname in ("127.0.0.1", "localhost"):
        raise RuntimeError(
            f"{LIVE_ENV} must name a database that is not this machine: a local copy never passes for live"
        )
    return live_url


def run(conn: db.Conn, name: str) -> tuple[bool, str]:
    """→ (passed, the line to print) for the check called `name`; an unknown name raises KeyError."""
    ok, counts = CHECKS[name](conn)
    return ok, f"{'PASS' if ok else 'FAIL'} {name}: {counts}"


# The school's children, with what each has: a family, a place next year, a line open on the exceptions list.
_KIDS = """
with t as (select id from tenant where slug = %(slug)s),
this as (select ends_on from academic_year where tenant_id = (select id from t)
         and internal.school_day((select id from t), now()) between starts_on and ends_on
         order by starts_on desc limit 1),
nxt as (select id, label from academic_year where tenant_id = (select id from t)
        and starts_on > (select ends_on from this) order by starts_on limit 1),
kids as (
  select c.id,
    exists (select 1 from family_child f where f.child_id = c.id) as fam,
    exists (select 1 from year_programme p where p.child_id = c.id and p.academic_year_id = (select id from nxt)) as placed,
    exists (select 1 from pii.family_exception e where e.child_id = c.id and e.resolved_at is null) as listed
  from child c
  where c.tenant_id = (select id from t) and c.active
    and not exists (select 1 from pii.family_exception e
                    where e.child_id = c.id and e.reason = 'not_in_file' and e.resolved_at is not null))
"""


def _row(conn: db.Conn, select: LiteralString) -> dict:
    return db.one(conn, _KIDS + select, {"slug": db.tenant_slug()})


def _one_family(conn: db.Conn) -> tuple[bool, str]:
    r = _row(
        conn,
        "select (select count(*) from kids) as kids, (select count(*) from family where tenant_id = (select id from t)) as fams,"
        " (select count(*) from kids where not fam) as without",
    )
    return r["fams"] >= 1 and r[
        "without"
    ] == 0, f"{r['kids']} children, {r['fams']} families, {r['without']} without a family"


def _parent_phone(conn: db.Conn) -> tuple[bool, str]:
    r = _row(
        conn,
        "select count(*) as fams, count(*) filter (where not exists (select 1 from parent p join pii.parent q on q.parent_id = p.id"
        " where p.family_id = f.id and q.phone is not null)) as without from family f where f.tenant_id = (select id from t)",
    )
    return r["fams"] >= 1 and r[
        "without"
    ] == 0, f"{r['fams']} families, {r['without']} without a parent's phone"


def _siblings_linked(conn: db.Conn) -> tuple[bool, str]:
    r = _row(
        conn,
        "select (select count(*) from (select 1 from family_child where tenant_id = (select id from t)"
        " group by family_id having count(*) >= 2) s) as fams,"
        " (select coalesce(sum(n), 0) from (select count(*) as n from family_child where tenant_id = (select id from t)"
        " group by family_id having count(*) >= 2) s) as kids,"
        " (select count(*) from (select 1 from pii.parent q join parent p on p.id = q.parent_id"
        " where q.tenant_id = (select id from t) and q.email is not null"
        " group by lower(q.email) having count(distinct p.family_id) > 1) s) as shared",
    )
    return (
        r["fams"] >= 1 and r["shared"] == 0,
        f"{r['fams']} families with brothers or sisters, {r['kids']} children in them, {r['shared']} emails in two families",
    )


def _next_year(conn: db.Conn) -> tuple[bool, str]:
    r = _row(
        conn,
        "select (select label from nxt) as label, (select count(*) from kids) as kids,"
        " (select count(*) from kids where placed) as placed, (select count(*) from kids where listed) as listed,"
        " (select count(*) from kids where fam and not placed and not listed) as neither",
    )
    ok = r["label"] is not None and r["placed"] >= 1 and r["neither"] == 0
    return (
        ok,
        f"{r['placed']} of {r['kids']} children placed for {r['label'] or 'no next year'}, {r['listed']} listed, {r['neither']} neither",
    )


def _exceptions_listed(conn: db.Conn) -> tuple[bool, str]:
    r = _row(
        conn,
        "select (select count(*) from kids) as kids,"
        " (select count(*) from kids where (not fam or not placed) and not listed) as missing",
    )
    reasons = conn.execute(
        "select reason, count(*) as n from pii.family_exception where resolved_at is null"
        " and tenant_id = (select id from tenant where slug = %s) group by reason order by reason",
        (db.tenant_slug(),),
    ).fetchall()
    by = ", ".join(f"{x['reason']}: {x['n']}" for x in reasons)
    return r["kids"] >= 1 and r["missing"] == 0, (
        f"{sum(x['n'] for x in reasons)} open on the list ({by}), {r['missing']} not placed and not listed"
    )


def _records(conn: db.Conn) -> tuple[bool, str]:
    """ADR 0194: the console is the one list. Each kind of drift is counted; staff facts are told, never failed on."""
    t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    r = db.one(
        conn,
        "with this as (select id from academic_year where tenant_id = %(t)s"
        " and internal.school_day(%(t)s, now()) between starts_on and ends_on order by starts_on desc limit 1),"
        " k as (select c.id, c.band, y.id is not null as placed, y.grade_code as grade, s.grade_code as class_grade,"
        "  e.id is not null as enrolled, exists (select 1 from family_child f where f.child_id = c.id) as fam"
        "  from child c left join year_programme y on y.child_id = c.id and y.academic_year_id = (select id from this)"
        "  left join enrolment e on e.child_id = c.id and e.to_date is null"
        "  left join school_class s on s.id = e.class_id where c.tenant_id = %(t)s and c.active)"
        " select (select count(*) from k) as kids, (select count(*) from k where not fam) as no_family,"
        " (select count(*) from k where not placed) as no_programme,"
        " (select count(*) from k where grade is not null and not enrolled) as no_class,"
        " (select count(*) from k where grade is not null and enrolled"
        "  and (class_grade <> grade or band is distinct from grade)) as disagree,"
        " (select count(*) from pii.family_exception where tenant_id = %(t)s and reason = 'daycare_only'"
        "  and resolved_at is null) as daycare_lines,"
        " (select count(*) from staff s where s.tenant_id = %(t)s and s.active and s.role_code is null"
        "  and not exists (select 1 from staff_role_grant g where g.staff_id = s.id"
        "   and internal.school_day(%(t)s, now()) between g.valid_from and coalesce(g.valid_to, 'infinity'))) as no_role,"
        " (select count(*) from staff s join pii.staff p on p.staff_id = s.id where s.tenant_id = %(t)s and s.active"
        "  and split_part(p.email, '@', 2) <> (select split_part(p2.email, '@', 2) from staff s2"
        "   join pii.staff p2 on p2.staff_id = s2.id where s2.tenant_id = %(t)s and s2.active"
        "   group by 1 order by count(*) desc, 1 limit 1)) as odd_email",
        {"t": t},
    )
    junk = len(tidy.unreferenced(conn, t))
    bad = {
        "without a family": r["no_family"],
        "without a programme this year": r["no_programme"],
        "graded without a class": r["no_class"],
        "class or band differing from the programme": r["disagree"],
        "open daycare-only lines": r["daycare_lines"],
        "inactive and unreferenced": junk,
    }
    told = f"; staff: {r['no_role']} without a current role, {r['odd_email']} on another email domain"
    return r["kids"] >= 1 and not any(bad.values()), (
        f"{r['kids']} children, " + ", ".join(f"{n} {w}" for w, n in bad.items()) + told
    )


CHECKS.update(
    {
        "one-family": _one_family,
        "parent-phone": _parent_phone,
        "siblings-linked": _siblings_linked,
        "next-year": _next_year,
        "exceptions-listed": _exceptions_listed,
        "records": _records,
    }
)
