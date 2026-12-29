"""One home for each figure (ADR 0330, docs/figures.md): the views say one thing, nothing else reads the rows under them, and the map,
the names the pages use and the pages agree."""

import datetime as dt
import os
import re

import pytest

from engine.core import db
from tests import rows

ROOT = db.REPO_ROOT
MAP = (ROOT / "docs" / "figures.md").read_text()
CODE = [
    p
    for d in ("packages/engine/engine", "apps/web/lib", "apps/web/app", "apps/web/components")
    for p in (ROOT / d).rglob("*")
    if p.suffix in (".py", ".ts", ".tsx")
]
needs_db = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _table(heading):
    part = MAP.split(f"## {heading}\n", 1)[1].split("\n## ", 1)[0]
    return [
        [c.strip() for c in line.strip("|").split(" | ")]
        for line in part.splitlines()
        if line.startswith("| `")
    ]


def test_rows_with_a_home_are_read_only_there():
    wrong = []
    for what, readers in _table("Rows only their home may read"):
        names = re.findall(r"`([^`]+)`", what)
        allowed = {f for f in re.findall(r"`([^`]+)`", readers) if "/" in f}
        assert all((ROOT / f).exists() for f in allowed), f"the map names a file that is gone: {allowed}"
        found = re.compile(
            "|".join(
                r"\bnot_units\b" if n == "not_units" else rf"\b(?:from|join)\s+(?:public\.)?{n}\b"
                for n in names
            ),
            re.I,
        )
        wrong += [
            f"{p.relative_to(ROOT)} reads {what}"
            for p in CODE
            if str(p.relative_to(ROOT)) not in allowed and found.search(p.read_text())
        ]
    assert not wrong, "read the figure's home instead (docs/figures.md):\n" + "\n".join(wrong)


def test_the_map_the_names_and_the_pages_agree():
    mapped = [re.search(r"`([^`]+)`", r[0]).group(1) for r in _table("The figures")]
    names = re.findall(r'^  "([a-z.-]+)",$', (ROOT / "apps/web/lib/figures.ts").read_text(), re.M)
    assert mapped == names, "docs/figures.md and apps/web/lib/figures.ts name different figures"
    pages = "\n".join(p.read_text() for p in CODE if p.suffix == ".tsx")
    shown = set(re.findall(r'\bfigure(?:\(|: )"([a-z.-]+)"', pages))
    assert shown == set(names), f"on no page: {set(names) - shown}; not in the map: {shown - set(names)}"


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def _marks(conn, child, *marks):
    t = rows.tenant(conn)
    for on, status, program in marks:
        conn.execute(
            "insert into attendance (tenant_id, child_id, on_date, program, status) values (%s, %s, %s, %s, %s)",
            (t, child, on, program, status),
        )
    return t


def _day(conn, child):
    q = "select on_date, mark, source from child_day where child_id = %s order by on_date"
    return [(r["on_date"], r["mark"], r["source"]) for r in conn.execute(q, (child,))]


@needs_db
def test_a_day_has_one_mark_the_registers_first_and_daycare_is_no_school_day(conn):
    child = rows.a_child(conn)
    mon, tue, wed = (dt.date(2026, 9, d) for d in (7, 8, 9))
    t = _marks(conn, child, (mon, "present", "G1"), (tue, "absent", "G1"), (wed, "present", "Daycare"))
    klass = conn.execute("select id from school_class where tenant_id = %s limit 1", (t,)).fetchone()
    klass = klass["id"] if klass else rows.a_class(conn, "G1 Fig", "G1")
    for mark, at in (("away", "09:00"), ("late", "09:30")):  # the register, corrected once
        conn.execute(
            "insert into register_mark (tenant_id, class_id, child_id, on_date, mark, marked_by, created_at)"
            " values (%s, %s, %s, %s, %s, 'a test', %s)",
            (t, klass, child, tue, mark, f"2026-09-08 {at}+05:30"),
        )
    assert _day(conn, child) == [(mon, "present", "report"), (tue, "present", "register")]


@needs_db
def test_the_share_present_is_of_marked_days_to_one_decimal(conn):
    q = "select attendance_pct(%s, %s) as p"
    got = [conn.execute(q, x).fetchone()["p"] for x in ((2, 3), (1, 8), (0, 5), (0, 0))]
    assert [None if g is None else float(g) for g in got] == [66.7, 12.5, 0.0, None]


@needs_db
def test_a_day_the_calendar_leaves_out_before_later_days_is_closed(conn):
    t = rows.tenant(conn)
    campus = conn.execute("select id from campus where tenant_id = %s limit 1", (t,)).fetchone()["id"]
    conn.execute(
        "delete from session where school_day_id in (select id from school_day where on_date > '2031-01-01')"
    )
    conn.execute("delete from school_day where on_date > '2031-01-01'")
    for on, kind in (("2031-02-03", "teaching"), ("2031-02-05", "holiday"), ("2031-02-07", "teaching")):
        conn.execute(
            "insert into school_day (tenant_id, campus_id, on_date, kind) values (%s, %s, %s, %s)",
            (t, campus, on, kind),
        )
    days = {"2031-02-03": True, "2031-02-04": False, "2031-02-05": False, "2031-02-07": True}
    days |= {"2031-02-08": False, "2031-02-10": True}  # past its end: Monday to Friday
    got = {d: conn.execute("select school_open_on(%s, %s) as o", (t, d)).fetchone()["o"] for d in days}
    assert got == days


@needs_db
def test_every_figure_reached_two_ways_is_one(conn):
    bad = {
        r["check_name"]: r["n"]
        for r in conn.execute((ROOT / "bin/prod-bar-figures.sql").read_text())
        if r["n"]
    }
    assert bad == {}
