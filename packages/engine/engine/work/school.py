"""The school's day as Work's nudges read it (ADR 0260, 0265): who has a device, the school's time zone, who Work is open to, and
whether a day is a school day. Reads only; each takes the connection and the tenant."""

import datetime as dt
from collections import defaultdict
from typing import Any

from engine.core import db, settings

HOURS = {
    "start": "08:00",
    "end": "18:00",
    "weekdays": [1, 2, 3, 4, 5],
}  # the desk's default when the school set none


def devices_of(conn: db.Conn, tenant: db.Id) -> dict[Any, list[dict]]:
    out: dict[Any, list[dict]] = defaultdict(list)
    sql = "select staff_id, endpoint, p256dh, auth from staff_push where tenant_id = %s order by created_at"
    for r in conn.execute(sql, (tenant,)).fetchall():
        out[r["staff_id"]].append(r)
    return out


def zone_of(conn: db.Conn, tenant: db.Id) -> str:
    here = settings.config(conn, "school.time_zone", None, tenant)
    if not isinstance(here, str) or not here:
        raise settings.MissingSetting("this database has no school.time_zone setting")
    return here


def eligible(conn: db.Conn, tenant: db.Id, today: dt.date) -> set[Any]:
    """The active staff Work is open to: every one while `work.on` names no roles, else those holding a named role (their
    own, or a grant in force today)."""
    on = settings.config(conn, "work.on", None, tenant)
    roles = on.get("roles") if isinstance(on, dict) else "all"
    if roles is None or roles == "all":
        rows = conn.execute("select id from staff where tenant_id = %s and active", (tenant,)).fetchall()
    else:
        rows = conn.execute(
            "select s.id from staff s where s.tenant_id = %s and s.active and (s.role_code = any(%s) or exists"
            " (select from staff_role_grant g where g.staff_id = s.id and g.role_code = any(%s) and g.valid_from <= %s"
            " and (g.valid_to is null or g.valid_to > %s)))",
            (tenant, list(roles), list(roles), today, today),
        ).fetchall()
    return {r["id"] for r in rows}


def is_school_day(conn: db.Conn, tenant: db.Id, day: dt.date) -> bool:
    """One of the school's weekdays (`tickets.school_hours`) and not a day every campus is shut."""
    hours = {**HOURS, **(settings.config(conn, "tickets.school_hours", None, tenant) or {})}
    if day.isoweekday() not in {int(d) for d in hours["weekdays"]}:
        return False
    shut = conn.execute(
        "select count(*) as n from (select on_date from school_day where tenant_id = %s and kind = 'holiday'"
        " and on_date = %s group by on_date having count(*) = (select count(*) from campus where tenant_id = %s)) x",
        (tenant, day, tenant),
    ).fetchone()
    return not (shut and shut["n"])
