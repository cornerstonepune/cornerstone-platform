"""ADR 0190: a child's day is one mark (the register's, else the report's class row), and the Attendance page's numbers.
Read through `engine.core.attendance` (`days`, `overview`), which imports this at its foot: import that, not this."""

import datetime as dt
from collections import defaultdict
from typing import Any

from engine.core import db, settings
from engine.core.attendance import care_programs, late_by_start

_DAYS = """
with kids as (
  select e.child_id, e.class_id, d::date as on_date
  from enrolment e join school_class k on k.id = e.class_id
  join generate_series(%(a)s::date, %(b)s::date, interval '1 day') d
    on e.from_date <= d and (e.to_date is null or e.to_date >= d)
  where (%(c)s::uuid[] is null or e.class_id = any(%(c)s::uuid[])) and k.tenant_id = %(t)s
), reg as (
  select distinct on (child_id, on_date) child_id, on_date, mark from register_mark
  where on_date between %(a)s and %(b)s order by child_id, on_date, created_at desc, id desc
), rep as (
  select distinct on (child_id, on_date) child_id, on_date, status, in_time, program from attendance
  where on_date between %(a)s and %(b)s and program <> all(%(care)s)
  order by child_id, on_date, (status = 'present') desc, updated_at desc
)
select k.child_id::text, k.class_id::text, k.on_date, reg.mark, rep.status, rep.in_time, rep.program
from kids k left join reg on reg.child_id = k.child_id and reg.on_date = k.on_date
left join rep on rep.child_id = k.child_id and rep.on_date = k.on_date
where reg.mark is not null or rep.status is not null
order by k.on_date, k.child_id
"""


def _tenant(conn: db.Conn) -> Any:
    return db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]


def days(conn: db.Conn, start: dt.date, end: dt.date, class_ids: list[str] | None) -> list[dict[str, Any]]:
    """One mark per enrolled child per school day: the newest register mark when there is one (here and late are
    present, away is absent), else the report's class-program row (care programs left out). A day with neither is not in
    the list. `late` is the register's late, or the report's in-time after the program's start; None when unknown."""
    starts: dict[str, str] = dict(settings.config(conn, "attendance.start_times", {}) or {})
    out: list[dict[str, Any]] = []
    q = {"a": start, "b": end, "c": class_ids, "t": _tenant(conn), "care": care_programs(conn)}
    for r in conn.execute(_DAYS, q).fetchall():
        if r["mark"] is not None:
            mark, late = ("absent", None) if r["mark"] == "away" else ("present", r["mark"] == "late")
        else:
            mark = r["status"]
            late = late_by_start(starts, r["program"], r["in_time"]) if mark == "present" else None
        out.append(
            {
                "child_id": r["child_id"],
                "class_id": r["class_id"],
                "on_date": r["on_date"],
                "mark": mark,
                "late": late,
            }
        )
    return out


def _pct(present: int, absent: int, leave: int) -> float | None:
    n = present + absent + leave
    return round(100 * present / n, 1) if n else None


def _tally(marks: list[dict[str, Any]]) -> dict[str, Any]:
    c = {m: sum(1 for x in marks if x["mark"] == m) for m in ("present", "absent", "leave")}
    return {**c, "pct": _pct(c["present"], c["absent"], c["leave"])}


def _in_a_row(marks: list[dict[str, Any]]) -> int:
    """How many of the child's latest marked school days, counting back, are absences (a leave day ends the run; whether a parent told is not asked)."""
    n = 0
    for x in reversed(marks):
        if x["mark"] != "absent":
            break
        n += 1
    return n


def overview(
    conn: db.Conn, start: dt.date, end: dt.date, class_ids: list[str] | None, today: dt.date
) -> dict[str, Any]:
    """The Attendance page's numbers for `class_ids` (None: every class of the school) between two dates. Code computes
    every number; a child is only an id. A percent is present ÷ (present + absent + leave): a school day the child has
    no mark on is counted as `unmarked` and left out of it. A class's school days are the days any child of it has a
    mark or a report row in a school programme; a day with only care-programme rows is not a school day."""
    marks = days(conn, start, end, class_ids)
    q = {"a": start, "b": end, "c": class_ids, "t": _tenant(conn), "care": care_programs(conn)}
    classes = conn.execute(
        "select k.id::text as id, k.grade_code as grade, k.section from school_class k where k.tenant_id = %(t)s"
        " and (%(c)s::uuid[] is null or k.id = any(%(c)s::uuid[])) and exists (select 1 from enrolment e where e.class_id = k.id"
        " and e.from_date <= %(b)s and (e.to_date is null or e.to_date >= %(a)s)) order by k.grade_code, k.section",
        q,
    ).fetchall()
    enrol = conn.execute(
        "select e.child_id::text as child_id, e.class_id::text as class_id, greatest(e.from_date, %(a)s) as f,"
        " least(coalesce(e.to_date, %(b)s), %(b)s) as t from enrolment e join school_class k on k.id = e.class_id"
        " where k.tenant_id = %(t)s and (%(c)s::uuid[] is null or e.class_id = any(%(c)s::uuid[]))"
        " and e.from_date <= %(b)s and (e.to_date is null or e.to_date >= %(a)s)",
        q,
    ).fetchall()
    # Care-only report rows are not school days: they are left out here, as in `_DAYS`.
    heard = conn.execute(
        "select distinct e.class_id::text as class_id, a.on_date from attendance a join enrolment e on e.child_id = a.child_id"
        " and e.from_date <= a.on_date and (e.to_date is null or e.to_date >= a.on_date) join school_class k on k.id = e.class_id"
        " where k.tenant_id = %(t)s and a.on_date between %(a)s and %(b)s and (%(c)s::uuid[] is null or e.class_id = any(%(c)s::uuid[]))"
        " and a.program <> all(%(care)s)",
        q,
    ).fetchall()
    class_days: dict[str, set[dt.date]] = defaultdict(set)
    for r in heard:
        class_days[r["class_id"]].add(r["on_date"])
    for m in marks:
        class_days[m["class_id"]].add(m["on_date"])

    by_child: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    by_class: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for m in marks:
        by_child[(m["child_id"], m["class_id"])].append(m)
        by_class[m["class_id"]].append(m)
    threshold = settings.threshold(conn, "attendance.watch_pct", 85)

    children: list[dict[str, Any]] = []
    watch: list[dict[str, Any]] = []
    for e in enrol:
        mine = by_child.get((e["child_id"], e["class_id"]), [])
        mine.sort(key=lambda x: x["on_date"])
        t = _tally(mine)
        marked = {x["on_date"] for x in mine}
        unmarked = sum(1 for d in class_days[e["class_id"]] if e["f"] <= d <= e["t"] and d not in marked)
        aways = [x["on_date"] for x in mine if x["mark"] == "absent"]
        children.append({
            "child_id": e["child_id"], "class_id": e["class_id"], "present": t["present"], "absent": t["absent"],
            "leave": t["leave"], "late": sum(1 for x in mine if x["late"]), "unmarked": unmarked, "pct": t["pct"],
            "last_away": aways[-1].isoformat() if aways else None,
        })  # fmt: skip
        why = _why(mine, class_days[e["class_id"]], t["pct"], threshold)
        watch += [{"child_id": e["child_id"], "class_id": e["class_id"], **w} for w in why]

    today_marks = {
        r["child_id"]: r["mark"]
        for r in conn.execute(
            "select distinct on (r.child_id) r.child_id::text as child_id, r.mark from register_mark r"
            " where r.on_date = %(d)s order by r.child_id, r.created_at desc, r.id desc",
            {"d": today},
        ).fetchall()
    }
    rows: list[dict[str, Any]] = []
    for k in classes:
        pupils = [e["child_id"] for e in enrol if e["class_id"] == k["id"] and e["f"] <= today <= e["t"]]
        state = [today_marks[c] for c in pupils if c in today_marks]
        mine = by_class.get(k["id"], [])
        weeks: dict[str, list[dict[str, Any]]] = defaultdict(list)
        months: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for m in mine:
            weeks[(m["on_date"] - dt.timedelta(days=m["on_date"].weekday())).isoformat()].append(m)
            months[m["on_date"].strftime("%Y-%m")].append(m)
        rows.append({
            "class_id": k["id"], "grade": k["grade"], "section": k["section"], **_tally(mine),
            "weeks": [{"week": w, "pct": _tally(v)["pct"]} for w, v in sorted(weeks.items())][-8:],
            "months": {m: _tally(v)["pct"] for m, v in sorted(months.items())},
            "today": {"taken": bool(state), "here": state.count("here"), "away": state.count("away"), "late": state.count("late")},
        })  # fmt: skip
    wd: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for m in marks:
        wd[m["on_date"].weekday()].append(m)
    names = "Monday Tuesday Wednesday Thursday Friday Saturday Sunday".split()
    return {
        "start": start.isoformat(), "end": end.isoformat(), "today": today.isoformat(),
        "school_pct": _tally(marks)["pct"], "watch_pct": threshold, "classes": rows, "children": children, "watch": watch,
        "weekdays": [{"weekday": i, "name": names[i], "pct": _tally(v)["pct"]} for i, v in sorted(wd.items())],
    }  # fmt: skip


def _why(
    mine: list[dict[str, Any]], school_days: set[dt.date], pct: float | None, threshold: float
) -> list[dict[str, Any]]:
    """The reasons one child is to be watched: under the percent; away 3 marked school days running; away on the same weekday 3
    of the class's last 6; late on 5 of the last 20 marked days."""
    out: list[dict[str, Any]] = []
    if pct is not None and pct < threshold:
        out.append({"reason": "under", "detail": f"{pct:g}%"})
    run = _in_a_row(mine)
    if run >= 3:
        out.append({"reason": "away_running", "detail": f"{run} days"})
    absent = {x["on_date"] for x in mine if x["mark"] == "absent"}
    for wd in range(5):
        last6 = sorted(d for d in school_days if d.weekday() == wd)[-6:]
        if sum(1 for d in last6 if d in absent) >= 3:
            out.append(
                {"reason": "same_weekday", "detail": "Monday Tuesday Wednesday Thursday Friday".split()[wd]}
            )
            break
    if sum(1 for x in mine[-20:] if x["late"]) >= 5:
        out.append({"reason": "late_often", "detail": "5 of the last 20 days"})
    return out
