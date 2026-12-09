"""ADR 0190: the school's attendance export (.xlsx) read, dry-run first, kept per program; a child's day is one mark
(the register's when there is one, else the report's class row); the Attendance page's numbers. Made-up names
('Zed Testchild'), a rolled-back transaction. Nothing with a name is ever in an answer."""

import base64
import datetime as dt
import io
import json
import os
import uuid

import pytest

from engine.core import attendance as at
from engine.core import db
from tests.voice_rows import a_k2_class

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

HEAD = ["Child Name", "Date", "Day", "Program", "Total Hours", "Hours", "In", "In Marked by", "Out", "Out Marked by",
        "Absent", "Absent Marked by", "Leave", "Leave Marked by"]  # fmt: skip


def _line(name, day, program="K2", *, inn="09:05 AM", by="Prashant Kaka(QR)", absent="---", leave="---"):
    gone = inn == "---"
    return [name, day, "Monday", program, "" if gone else "4 hrs", 0, inn, "---" if gone else by,
            "---" if gone else "01:05 PM", "---", absent, "---", leave, "---"]  # fmt: skip


def _xlsx(lines, *, title_rows=4):
    """An export as the school's app writes it: a Summary sheet, then "Consolidated Report" with a title block above the header."""
    import openpyxl

    wb = openpyxl.Workbook()
    wb.active.title = "Summary"
    ws = wb.create_sheet("Consolidated Report")
    ws.append(["Cornerstone School         Children Attendance Report"])
    for _ in range(title_rows - 1):
        ws.append([])
    ws.append(HEAD)
    for line in lines:
        ws.append(line)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


@pytest.fixture
def world():
    with db.connect() as c:
        k = a_k2_class(c)
        child = c.execute(
            "select e.child_id from enrolment e where e.class_id = %s and e.roll_no = '3'", (k["class"],)
        ).fetchone()["child_id"]
        name = f"Zed{uuid.uuid4().hex[:6]} Testchild"
        c.execute(
            "update pii.child set first_name = %s, last_name = 'Testchild' where child_id = %s",
            (name.split()[0], child),
        )
        yield c, k, child, name
        c.rollback()


def _rows(c, child):
    return c.execute(
        "select on_date, program, status, how from attendance where child_id = %s order by on_date, program",
        (child,),
    ).fetchall()


def _save(c, klass, on, marks):
    c.execute(
        "select register_save(%s, %s, %s::jsonb, 'Bina Basil', true)",
        (klass, on, json.dumps([{"child_id": str(kid), "mark": m} for kid, m in marks])),
    )


def test_the_export_is_read_from_its_consolidated_sheet_wherever_the_header_row_is(world):
    c, k, child, name = world
    for title_rows in (4, 2):
        rows = at.read_xlsx(
            _xlsx([_line(name, "28 Sept 2026"), _line(name, "29 Sept 2026")], title_rows=title_rows)
        )
        assert [r["date"] for r in rows] == ["28 Sept 2026", "29 Sept 2026"]
        assert rows[0]["name"] == name and rows[0]["program"] == "K2" and rows[0]["in"] == "09:05 AM"
        assert rows[0]["in_by"] == "Prashant Kaka(QR)"
    with pytest.raises(ValueError):
        at.read_xlsx(b"not a workbook")


def test_a_dry_run_writes_nothing_and_says_what_a_load_would_do_without_a_name(world):
    c, k, child, name = world
    rows = at.read_xlsx(_xlsx([_line(name, "28 Sept 2026"), _line(name, "28 Sept 2026", "Daycare"),
                               _line("Nobody Atall", "28 Sept 2026", "Grade 2")]))  # fmt: skip
    dry = at.load(c, rows, dry_run=True)
    assert _rows(c, child) == []
    assert dry["dry_run"] is True and dry["rows"] == 3 and dry["loaded"] == 2 and dry["not_loaded"] == 1
    assert dry["children"] == 1 and dry["care_rows"] == 1
    assert dry["first_day"] == "2026-09-28" and dry["last_day"] == "2026-09-28"
    assert dry["programs"] == {"K2": 1, "Daycare": 1, "Grade 2": 1}
    assert dry["skipped"] == [{"row": 3, "program": "Grade 2", "why": "no child of that name"}]
    assert name not in json.dumps(dry, default=str) and "Nobody" not in json.dumps(dry, default=str)
    real = at.load(c, rows)
    assert {k_: real[k_] for k_ in ("rows", "loaded", "not_loaded", "children", "care_rows")} == {
        k_: dry[k_] for k_ in ("rows", "loaded", "not_loaded", "children", "care_rows")
    }


def test_a_daycare_row_on_the_same_day_is_kept_beside_the_class_row_never_over_it(world):
    c, k, child, name = world
    at.load(
        c,
        at.read_xlsx(
            _xlsx([_line(name, "28 Sept 2026"), _line(name, "28 Sept 2026", "Daycare", inn="01:40 PM")])
        ),
    )
    got = [(r["program"], r["status"]) for r in _rows(c, child)]
    assert got == [("Daycare", "present"), ("K2", "present")]
    at.load(c, at.read_xlsx(_xlsx([_line(name, "28 Sept 2026", absent="09:30 AM", inn="---")])))
    assert [(r["program"], r["status"]) for r in _rows(c, child)] == [
        ("Daycare", "present"),
        ("K2", "absent"),
    ]


def test_how_the_in_time_was_marked_is_kept_never_who(world):
    c, k, child, name = world
    at.load(c, at.read_xlsx(_xlsx([_line(name, "28 Sept 2026", by="Prashant Kaka(QR)"),
                                   _line(name, "29 Sept 2026", by="Radhika(AT)"),
                                   _line(name, "30 Sept 2026", absent="09:00 AM", inn="---")])))  # fmt: skip
    assert [r["how"] for r in _rows(c, child)] == ["gate", "hand", None]
    held = json.dumps(
        [dict(r) for r in c.execute("select * from attendance where child_id = %s", (child,))], default=str
    )
    assert "Prashant" not in held and "Radhika" not in held


def test_a_childs_day_is_the_registers_mark_when_there_is_one_else_the_reports_class_row(world):
    c, k, child, name = world
    at.load(c, at.read_xlsx(_xlsx([_line(name, "01 Dec 2026"), _line(name, "02 Dec 2026"),
                                   _line(name, "03 Dec 2026", "Daycare")])))  # fmt: skip
    _save(c, k["class"], dt.date(2026, 12, 2), [(child, "away")])
    days = at.days(c, dt.date(2026, 12, 1), dt.date(2026, 12, 3), [str(k["class"])])
    mine = {d["on_date"]: d["mark"] for d in days if d["child_id"] == str(child)}
    # 1 Dec: report present; 2 Dec: the register's away wins; 3 Dec: only a Daycare row, so the class day is unmarked.
    assert mine == {dt.date(2026, 12, 1): "present", dt.date(2026, 12, 2): "absent"}


def test_the_percent_leaves_unmarked_days_out_and_counts_them_apart(world):
    c, k, child, name = world
    at.load(c, at.read_xlsx(_xlsx([_line(name, "01 Dec 2026"), _line(name, "02 Dec 2026"), _line(name, "03 Dec 2026"),
                                   _line(name, "04 Dec 2026", absent="09:10 AM", inn="---"),
                                   _line(name, "07 Dec 2026", "Daycare")])))  # fmt: skip
    # 7 Dec: the class took its register for another child, not this one: a school day this child is unmarked on.
    # 8 Dec: only a Daycare row (this child's): care alone never makes a school day.
    other = c.execute(
        "select child_id from enrolment where class_id = %s and child_id <> %s limit 1", (k["class"], child)
    ).fetchone()["child_id"]
    _save(c, k["class"], dt.date(2026, 12, 7), [(other, "here")])
    at.load(c, at.read_xlsx(_xlsx([_line(name, "08 Dec 2026", "Daycare")])))
    view = at.overview(
        c, dt.date(2026, 12, 1), dt.date(2026, 12, 8), [str(k["class"])], today=dt.date(2026, 12, 8)
    )
    me = next(r for r in view["children"] if r["child_id"] == str(child))
    assert (me["present"], me["absent"], me["leave"]) == (3, 1, 0)
    assert me["pct"] == 75.0 and me["unmarked"] == 1
    assert name not in json.dumps(view, default=str)


def test_children_to_watch_say_why(world):
    c, k, child, name = world
    c.execute("update config set value = '85'::jsonb where key = 'attendance.watch_pct'")
    away = [_line(name, f"0{d} Dec 2026", absent="09:00 AM", inn="---") for d in (2, 3, 4)]
    at.load(c, at.read_xlsx(_xlsx([_line(name, "01 Dec 2026"), *away])))
    view = at.overview(
        c, dt.date(2026, 12, 1), dt.date(2026, 12, 4), [str(k["class"])], today=dt.date(2026, 12, 4)
    )
    why = {w["reason"] for w in view["watch"] if w["child_id"] == str(child)}
    assert "under" in why and "away_running" in why


def test_the_import_route_is_for_a_coordinator_and_dry_runs_by_default(world, monkeypatch):
    from fastapi.testclient import TestClient

    from engine.api import deps
    from engine.api.app import app

    c, k, child, name = world
    monkeypatch.setenv("ENGINE_KEY", "test-engine-key")
    h = {"X-Engine-Key": "test-engine-key"}
    body = {"actor": k["email"], "file": base64.b64encode(_xlsx([_line(name, "28 Sept 2026")])).decode()}
    app.dependency_overrides[deps.get_conn] = lambda: c
    try:
        with TestClient(app) as client:
            assert client.post("/attendance/import", json=body, headers=h).status_code == 403
            assert client.post("/attendance/import", json=body).status_code == 401
            bad = body | {"file": base64.b64encode(b"nope").decode()}
            c.execute(
                "insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)"
                " select tenant_id, staff_id, 'coordinator', '2026-01-01', 'test' from pii.staff where email = %s",
                (k["email"],),
            )
            assert client.post("/attendance/import", json=bad, headers=h).status_code == 422
            dry = client.post("/attendance/import", json=body, headers=h)
            assert dry.status_code == 200 and dry.json()["dry_run"] is True and _rows(c, child) == []
            done = client.post("/attendance/import", json=body | {"dry_run": False}, headers=h)
            assert done.status_code == 200 and done.json()["loaded"] == 1 and len(_rows(c, child)) == 1
    finally:
        app.dependency_overrides.clear()


def test_a_daycare_row_follows_the_childs_class_match_when_the_name_matched_by_first_name_in_grade(world):
    """ADR 0190 item 3b: a care program has no grade, so a child the report names differently from the record (matched in
    the class by first name in the grade) was refused on every daycare row. A care row now takes the one child its name
    matched in a class program; a name matched in no class program, or to two children, still loads nothing."""
    c, k, child, name = world
    first = name.split()[0]
    # kept by first name only, as some records are
    c.execute("update pii.child set last_name = '' where child_id = %s", (child,))
    grade = c.execute(
        "select k.grade_code from enrolment e join school_class k on k.id = e.class_id where e.child_id = %s and e.to_date is null",
        (child,),
    ).fetchone()["grade_code"]
    c.execute(
        "insert into config (tenant_id, key, value) select id, 'attendance.program_grades', jsonb_build_object('K2', %s::text)"
        " from tenant where slug = %s on conflict (tenant_id, key) do update set value = excluded.value",
        (grade, db.tenant_slug()),
    )
    other = f"{first} Surnamegiven"
    out = at.load(c, at.read_xlsx(_xlsx([
        _line(other, "28 Sept 2026"), _line(other, "28 Sept 2026", "Daycare", inn="01:40 PM"),
        _line(other, "29 Sept 2026", "Daycare", inn="01:40 PM"), _line("Nobody Atall", "28 Sept 2026", "Daycare"),
    ])))  # fmt: skip
    assert [(r["on_date"].isoformat(), r["program"]) for r in _rows(c, child)] == [
        ("2026-09-28", "Daycare"), ("2026-09-28", "K2"), ("2026-09-29", "Daycare"),
    ]  # fmt: skip
    assert out["loaded"] == 3 and out["care_rows"] == 2
    assert out["skipped"] == [{"row": 4, "program": "Daycare", "why": "no child of that name"}]
