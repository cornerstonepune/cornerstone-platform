"""Attendance per child per day (CP-42): loaded from the school's attendance report, read for a child and for a class.

The report has names; they never reach a table, a log or an answer. A row is matched to a child by the name in `pii.child`
(first and last name, spaces and case ignored); a name that matches no child, or more than one, is not loaded and is
reported by its row number and program only, never guessed. Who marked a row is not kept. A row says `leave` when it
carries a leave time, `absent` when it carries an absent time or has no in-time and no minutes, else `present`.
ADR 0190: the report is kept per program (a daycare row beside the class row), read from the .xlsx with a dry run first,
and a child's day is one mark (the register's, else the report's class row)."""

import datetime as dt
import io
import json
import re
import zipfile
from collections import defaultdict
from typing import Any

from engine.core import db, settings

_MONTHS = {m: i for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split(), 1)}
_NONE = {"", "---", "-", "none"}


def _clean(v: Any) -> str:
    return "" if v is None else str(v).strip()


def parse_date(text: Any) -> dt.date | None:
    """`28 Sept 2026` → a date (the month is read by its first three letters); None when it is not one."""
    m = re.fullmatch(r"(\d{1,2})\s+([A-Za-z]{3,})\.?,?\s+(\d{4})", _clean(text))
    month = _MONTHS.get(m.group(2)[:3].lower()) if m else None
    try:
        return dt.date(int(m.group(3)), month, int(m.group(1))) if m and month else None
    except ValueError:
        return None


def parse_time(text: Any) -> dt.time | None:
    """`09:35 AM` → a time; None for a dash or nothing."""
    t = _clean(text)
    if t.lower() in _NONE:
        return None
    for fmt in ("%I:%M %p", "%H:%M"):
        try:
            return dt.datetime.strptime(t, fmt).time()
        except ValueError:
            continue
    return None


def parse_minutes(*texts: Any) -> int | None:
    """`2 hrs, 59 mins` → 179; `4 hrs` → 240; `0 mins` or 0 → 0; the first of the texts that says anything."""
    for text in texts:
        t = _clean(text)
        if t.lower() in _NONE:
            continue
        hours, mins = re.search(r"(\d+)\s*hr", t), re.search(r"(\d+)\s*min", t)
        if hours or mins:
            return int(hours.group(1) if hours else 0) * 60 + int(mins.group(1) if mins else 0)
        if re.fullmatch(r"\d+(\.\d+)?", t):
            return round(float(t) * 60) if "." in t else int(t)
    return None


def status_of(row: dict[str, Any], minutes: int | None, in_time: dt.time | None) -> str:
    if _clean(row.get("leave")).lower() not in _NONE:
        return "leave"
    if _clean(row.get("absent")).lower() not in _NONE or (in_time is None and not minutes):
        return "absent"
    return "present"


class _Index:
    """The report's names matched to children by one door inside pii (`pii.match_report_names`): the engine's role never
    reads `pii.child`. The distinct (name, program) pairs go in with the grade each program is
    (`attendance.program_grades`); child ids come back, full name first, else by first name in the grade."""

    def __init__(self, conn: db.Conn, tenant: Any, rows: list[dict[str, Any]], actor: str) -> None:
        grades: dict[str, str] = dict(settings.config(conn, "attendance.program_grades", {}) or {})
        pairs = sorted({(_clean(r.get("name")), _clean(r.get("program"))) for r in rows})
        asked = [
            {"n": i, "name": name, "grade": grades.get(program)} for i, (name, program) in enumerate(pairs)
        ]
        self.found: dict[tuple[str, str], tuple[list[Any], bool]] = {}
        if asked:
            hits: dict[int, list[Any]] = defaultdict(list)
            by_grade: dict[int, bool] = {}
            for r in conn.execute(
                "select n, child_id, by_grade from pii.match_report_names(%s, %s::jsonb, %s)",
                (tenant, json.dumps(asked), actor),
            ).fetchall():
                hits[r["n"]].append(r["child_id"])
                by_grade[r["n"]] = r["by_grade"]
            self.found = {p: (hits.get(i, []), by_grade.get(i, False)) for i, p in enumerate(pairs)}

    def find(
        self, name: Any, program: str, care: frozenset[str] | set[str] = frozenset()
    ) -> tuple[list[Any], bool]:
        """The children this report name can be, and whether it was by first name in the grade. More than one is never
        picked. A care program has no grade: when its own lookup found no child, it takes the one child the same name
        matched in the file's class programs (ADR 0190 item 3b); no class match, or two children, stays as it was."""
        ids, in_grade = self.found.get((_clean(name), program), ([], False))
        if ids or program not in care:
            return ids, in_grade
        n = _clean(name)
        hit = {c for (nm, p), (cs, _) in self.found.items() if nm == n and p not in care for c in cs}
        if len(hit) != 1:
            return ids, in_grade
        return list(hit), any(
            g for (nm, p), (cs, g) in self.found.items() if nm == n and p not in care and cs
        )


_COLUMNS = {
    "child name": "name", "date": "date", "program": "program", "total hours": "total_hours", "hours": "hours",
    "in": "in", "in marked by": "in_by", "out": "out", "absent": "absent", "leave": "leave",
}  # fmt: skip


def _cell(v: Any) -> Any:
    """A workbook cell as the loader reads text: a date or time cell as the report writes it, nothing as an empty string."""
    if isinstance(v, dt.datetime):
        return v.strftime("%d %b %Y") if v.time() == dt.time(0) else v.strftime("%I:%M %p")
    if isinstance(v, dt.date):
        return v.strftime("%d %b %Y")
    if isinstance(v, dt.time):
        return v.strftime("%I:%M %p")
    return "" if v is None else v


def read_xlsx(data: bytes) -> list[dict[str, Any]]:
    """The rows of the "Consolidated Report" sheet of the school's attendance export. The header row is the first one with
    "Date" and "Program" among its cells (a title block sits above it). Raises ValueError for anything that is not that
    workbook. Each row: name, date, program, total_hours, hours, in, in_by, out, absent, leave."""
    import openpyxl
    from openpyxl.utils.exceptions import InvalidFileException

    try:
        book = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except (InvalidFileException, OSError, KeyError, ValueError, zipfile.BadZipFile) as err:
        raise ValueError("This is not an .xlsx workbook.") from err
    try:
        if "Consolidated Report" not in book.sheetnames:
            raise ValueError('The workbook has no "Consolidated Report" sheet.')
        head: dict[int, str] | None = None
        out: list[dict[str, Any]] = []
        for cells in book["Consolidated Report"].iter_rows(values_only=True):
            if head is None:
                names = [_clean(c).lower() for c in cells]
                if "date" in names and "program" in names:
                    head = {i: _COLUMNS[n] for i, n in enumerate(names) if n in _COLUMNS}
                continue
            row = {key: _cell(cells[i]) for i, key in head.items() if i < len(cells)}
            if any(_clean(v) for v in row.values()):
                out.append(row)
        if head is None:
            raise ValueError("The sheet has no header row with Date and Program.")
        return out
    finally:
        book.close()


def _how(by: Any) -> str | None:
    """How the in-time was marked: the report's "(QR)" is the gate, "(AT)" a hand; never who."""
    t = _clean(by).upper()
    return "gate" if t.endswith("(QR)") else "hand" if t.endswith("(AT)") else None


def load(
    conn: db.Conn, rows: list[dict[str, Any]], dry_run: bool = False, actor: str = "engine"
) -> dict[str, Any]:
    """Write each row of the report as that child's day in that program. Idempotent: the same report twice leaves the
    same rows. `dry_run` writes nothing and answers what a load would do. The answer counts the rows, the children,
    the care rows, the days it spans and the programs, and lists the rows not loaded by number (from 1) and program:
    never a name."""
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    known = _Index(conn, tenant, rows, actor)
    care = set(settings.config(conn, "attendance.care_programs", []) or [])
    by_grade = loaded = care_rows = 0
    skipped: list[dict[str, Any]] = []
    seen: set[tuple[Any, dt.date]] = set()
    kids: set[Any] = set()
    seen_days: list[dt.date] = []
    batch: dict[tuple[Any, dt.date, str], tuple[Any, ...]] = {}
    programs: dict[str, int] = defaultdict(int)
    for n, row in enumerate(rows, 1):
        day, program = parse_date(row.get("date")), _clean(row.get("program"))
        if program:
            programs[program] += 1
        ids, in_grade = known.find(row.get("name"), program, care)
        if day is None or not program:
            skipped.append({"row": n, "program": program or None, "why": "not a date or no program"})
            continue
        if len(ids) != 1:
            skipped.append(
                {
                    "row": n,
                    "program": program,
                    "why": "no child of that name" if not ids else "two children of that name",
                }
            )
            continue
        in_time, minutes = parse_time(row.get("in")), parse_minutes(row.get("total_hours"), row.get("hours"))
        if not dry_run:
            batch[(ids[0], day, program)] = (
                tenant, ids[0], day, program, status_of(row, minutes, in_time), in_time, parse_time(row.get("out")),
                minutes, _how(row.get("in_by")),
            )  # fmt: skip
        seen.add((ids[0], day))
        kids.add(ids[0])
        seen_days.append(day)
        loaded += 1
        by_grade += int(in_grade)
        care_rows += int(program in care)
    if batch:
        conn.cursor().executemany(
            "insert into attendance (tenant_id, child_id, on_date, program, status, in_time, out_time, minutes, how)"
            " values (%s, %s, %s, %s, %s, %s, %s, %s, %s)"
            " on conflict (tenant_id, child_id, on_date, program) do update set status = excluded.status,"
            " in_time = excluded.in_time, out_time = excluded.out_time, minutes = excluded.minutes,"
            " how = excluded.how, updated_at = now()",
            list(batch.values()),
        )
    return {
        "dry_run": dry_run, "rows": len(rows), "loaded": loaded, "by_first_name_in_grade": by_grade,
        "days_written": len(seen), "not_loaded": len(skipped), "children": len(kids), "care_rows": care_rows,
        "first_day": min(seen_days).isoformat() if seen_days else None, "last_day": max(seen_days).isoformat() if seen_days else None,
        "programs": dict(programs),
        "children_not_matched": len({s["row"] for s in skipped if s["why"] != "not a date or no program"}),
        "skipped": skipped[:200],
    }  # fmt: skip


def late_by_start(starts: dict[str, str], program: str, in_time: dt.time | None) -> bool | None:
    """Late by the school's start time for the program (`attendance.start_times`); None when none is set."""
    t = parse_time(starts.get(program))
    return None if t is None or in_time is None else in_time > t


def care_programs(conn: db.Conn) -> list[str]:
    """The report's programs that are care, not class (`attendance.care_programs`): never counted in class attendance."""
    return list(settings.config(conn, "attendance.care_programs", []) or [])


_SUM = """
select {bucket} as bucket, count(*) as days, count(*) filter (where status = 'present') as present,
  count(*) filter (where status = 'absent') as absent, count(*) filter (where status = 'leave') as leave
from attendance a {join}
where {who} and a.on_date between %(a)s and %(b)s and a.program <> all(%(care)s) group by 1 order by 1
"""


def _shape(r: dict[str, Any]) -> dict[str, Any]:
    return {
        "bucket": r["bucket"], "days": r["days"], "present": r["present"], "absent": r["absent"], "leave": r["leave"],
        "present_pct": round(100 * r["present"] / r["days"], 1) if r["days"] else None,
    }  # fmt: skip


def child(conn: db.Conn, child_id: str, start: dt.date, end: dt.date) -> dict[str, Any]:
    """One child's days between two dates, by month, with the late arrivals by the school's start time."""
    q = {"c": child_id, "a": start, "b": end, "care": care_programs(conn)}
    sql = _SUM.format(bucket="to_char(a.on_date, 'YYYY-MM')", join="", who="a.child_id = %(c)s")
    months = [_shape(r) for r in conn.execute(sql, q).fetchall()]
    starts: dict[str, str] = dict(settings.config(conn, "attendance.start_times", {}) or {})
    count: dict[str, int] = defaultdict(int)
    known: set[str] = set()
    for r in conn.execute(
        "select to_char(on_date, 'YYYY-MM') as m, program, in_time from attendance"
        " where child_id = %(c)s and status = 'present' and on_date between %(a)s and %(b)s and program <> all(%(care)s)",
        q,
    ).fetchall():
        flag = late_by_start(starts, r["program"], r["in_time"])
        if flag is not None:
            known.add(r["m"])
            count[r["m"]] += flag
    for m in months:
        m["late"] = count[m["bucket"]] if m["bucket"] in known else None
    tot = {k: sum(m[k] for m in months) for k in ("days", "present", "absent", "leave")}
    return {"start": start.isoformat(), "end": end.isoformat(), **tot,
            "present_pct": round(100 * tot["present"] / tot["days"], 1) if tot["days"] else None, "months": months}  # fmt: skip


def klass(conn: db.Conn, class_id: str, start: dt.date, end: dt.date, by: str = "week") -> dict[str, Any]:
    """A class's days between two dates by week (its Monday) or month: the children enrolled in it on each day."""
    bucket = (
        "to_char(date_trunc('month', a.on_date), 'YYYY-MM')"
        if by == "month"
        else "to_char(date_trunc('week', a.on_date), 'YYYY-MM-DD')"
    )
    join = "join enrolment e on e.child_id = a.child_id and e.from_date <= a.on_date and (e.to_date is null or e.to_date >= a.on_date)"
    sql = _SUM.format(bucket=bucket, join=join, who="e.class_id = %(c)s")
    rows = conn.execute(sql, {"c": class_id, "a": start, "b": end, "care": care_programs(conn)}).fetchall()
    return {
        "start": start.isoformat(),
        "end": end.isoformat(),
        "by": by,
        "buckets": [_shape(r) for r in rows],
    }


# ADR 0190: a child's day is one mark, and the Attendance page's numbers: `engine.core.attendance_view` (kept apart for size).
from engine.core.attendance_view import days as days  # noqa: E402
from engine.core.attendance_view import overview as overview  # noqa: E402
