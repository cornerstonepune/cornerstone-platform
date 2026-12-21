"""People and enrolment: `engine staff import` and `engine enrol k2` (goals/m0-05-people-enrolment.yaml).

Two loaders, one rule for both. A dry run reads, compares and prints what it would do, and writes nothing; `apply` writes
it all in one transaction, and only if no row is refused. Running either twice changes nothing the second time. Neither
prints a name, an email, a phone number or a birthday: a report says line numbers and roll numbers.

`import_staff` gives each person on the staff list (`staff` / `pii.staff`, the one list since CP-27 group 4) a dated
grant of their role when it is held for the whole campus and they hold none. `enrol_k2` reads the school's Children List (number,
name, birthday), makes the grade's class for the campus and year when it is not there, and enrols each child with the number as
their roll number. A child is made new unless `match_existing` says a child already sitting at that roll number in the grade is
the same person; a blank birthday enrols the child with birthday not known (ADR 0112). A child's evidence, answers and state are
never read or written here.
"""

import csv
import io
import re
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from typing import Any

import psycopg

from engine.core import db, programme, settings, signer
from engine.core import staff_write as write
from engine.core.report import Report
from engine.core.staff import staff as signin_list

DEFAULT_LETTER = "A"  # the class's own section within the grade (K2-A)
ROLL = re.compile(r"^[A-Za-z0-9-]{1,8}$")
COLUMNS = ("number", "name", "birthday")
DATE_FORMATS = ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%d %b %Y", "%d %B %Y")
AGE_YEARS = (1, 17)  # a birthday outside this is a typing slip on a class list, refused rather than stored.
# Up to 17: the school runs to Grade 10 (IGCSE), and a Grade 5 child is often 11 (10 refused real Grade 5 children).


def _tenant(conn: db.Conn) -> Any:
    return db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]


def year_label(on: date) -> str:
    """The school year a date is in, April to March: 2026-11-03 → '2026-27'."""
    start = on.year if on.month >= 4 else on.year - 1
    return f"{start}-{(start + 1) % 100:02d}"


def parse_birthday(text: str, today: date) -> date:
    """→ the date, day first as the school writes it. A two-digit year, a date that is not a date, and an age a class list
    does not hold are refused, never guessed."""
    for fmt in DATE_FORMATS:
        try:
            d = datetime.strptime(text.strip(), fmt).date()
        except ValueError:
            continue
        low, high = AGE_YEARS
        if not date(today.year - high - 1, today.month, 1) < d <= date(today.year - low, today.month, 28):
            raise ValueError("that birthday is outside the ages a class list holds — check the year")
        return d
    raise ValueError("birthday not read — write it 25/12/2020 or 2020-12-25")


# ---------------------------------------------------------------- staff import


def import_staff(conn: db.Conn, by: str, apply: bool) -> Report:
    """Grant each person on the staff list their role. A role held for the whole campus is granted from today, once; a
    role held for a class or a child (the list's `specialist`) needs that class or child, so it is left to be set there.
    `by` is the signer's email; grants carry their staff id (signer.py)."""
    out = Report()
    tenant = _tenant(conn)
    entries = signin_list(conn)
    if by.strip() and signer.lookup(conn, by) is None:
        out.refuse(signer.REFUSED)
        return out
    scope = {
        r["code"]: r["scope"]
        for r in conn.execute("select code, scope from role where tenant_id = %s", (tenant,)).fetchall()
    }
    grants: list[tuple[Any, str]] = []
    for n, entry in enumerate(entries, start=1):
        role = str(entry["role"])
        if scope[role] != "campus":
            out.count("roles left to set")
            out.lines.append(f"  person {n}: {role} is held for a {scope[role]}: set it there")
        elif conn.execute(
            "select 1 from staff_role_grant where staff_id = %s and role_code = %s and valid_to is null",
            (entry["id"], role),
        ).fetchone():
            out.count("already there")
        else:
            out.count("roles granted")
            out.lines.append(f"  person {n}: would grant {role}")
            grants.append((entry["id"], role))
    if apply and not out.refused:
        write.grant_all(conn, tenant, grants, signer.resolve(conn, by))
    return out


# ---------------------------------------------------------------- the class list


@dataclass
class Row:
    line: int
    roll: str
    first: str
    last: str
    born: date | None


def read_list(path: Path, today: date, out: Report) -> list[Row]:
    """The rows of the Children List that are clean, each refusal said by line. A file missing a column is refused whole;
    a number or a name or a birthday twice is refused on its second line."""
    text = Path(path).read_text(encoding="utf-8-sig")
    delim = "\t" if "\t" in (text.splitlines() or [""])[0] else ","
    rows = csv.reader(io.StringIO(text), delimiter=delim)
    head = [h.strip().lower() for h in next(rows, list[str]())]
    missing = [c for c in COLUMNS if c not in head]
    if missing:
        raise ValueError(
            f"the list has no column called {', '.join(missing)} — it needs a header row: {', '.join(COLUMNS)}"
        )
    at = {c: head.index(c) for c in COLUMNS}
    kept: list[Row] = []
    seen_roll: dict[str, int] = {}
    seen_child: dict[tuple[str, date | None], int] = {}
    for line, raw in enumerate(rows, start=2):
        if not any(cell.strip() for cell in raw):
            continue
        cell = {c: (raw[i].strip() if i < len(raw) else "") for c, i in at.items()}
        parts = cell["name"].split()
        if not ROLL.match(cell["number"]):
            out.refuse(
                f"line {line}: the number {cell['number']!r} is not a roll number (1 to 8 letters, digits or -)"
            )
            continue
        if not parts:
            out.refuse(f"line {line}: roll {cell['number']} has no name")
            continue
        born: date | None = None  # a blank birthday cell enrols the child with birthday not known (ADR 0112)
        if cell["birthday"]:
            try:
                born = parse_birthday(cell["birthday"], today)
            except ValueError as e:
                out.refuse(f"line {line}: roll {cell['number']}: {e}")
                continue
        who = (" ".join(parts).lower(), born)
        if cell["number"] in seen_roll:
            out.refuse(f"line {line}: roll {cell['number']} is also on line {seen_roll[cell['number']]}")
            continue
        if who in seen_child:
            out.refuse(f"line {line}: roll {cell['number']} is the same child as line {seen_child[who]}")
            continue
        seen_roll[cell["number"]], seen_child[who] = line, line
        kept.append(Row(line, cell["number"], parts[0], " ".join(parts[1:]), born))
    return kept


def _grade(conn: db.Conn, tenant: Any, name: str) -> str:
    """The code of the grade the command is named for (`k2`), from the `grade` table: a grade is a row, not a string here."""
    row = conn.execute(
        "select code from grade where tenant_id = %s and lower(code) = lower(%s)", (tenant, name.strip())
    ).fetchone()
    if row is None:
        raise ValueError(f"no grade called {name}")
    return str(row["code"])


def _campus_id(conn: db.Conn, tenant: Any, grade: str, named: str | None) -> Any:
    """The id of the campus a class of `grade` goes to: the one named (`--campus`), else the one campus the setting
    `school.campus_grades` gives the grade, else the only campus. Two campuses holding the grade and none named refuses."""
    campuses = conn.execute("select id, name from campus where tenant_id = %s", (tenant,)).fetchall()
    names = settings.config(conn, "school.campus_grades", {}, tenant)  # {campus name: [grade, ...]}
    if named is not None:
        here = [c for c in campuses if c["name"].strip().lower() == named.strip().lower()]
        if not here:
            raise ValueError(f"no campus called {named}")
        if names.get(here[0]["name"]) is not None and grade not in names[here[0]["name"]]:
            raise ValueError(
                f"{here[0]['name']} does not hold grade {grade} in the setting school.campus_grades"
            )
        return here[0]["id"]
    held = [c for c in campuses if grade in names.get(c["name"], [])]
    if len(held) > 1:
        both = " and ".join(sorted(c["name"] for c in held))
        raise ValueError(f"grade {grade} is at {both}: name the campus with --campus")
    held = held or (campuses if len(campuses) == 1 else [])
    if len(held) != 1:
        raise ValueError(f"no campus holds grade {grade}: name it in the setting school.campus_grades")
    return held[0]["id"]


def _class_ids(
    conn: db.Conn,
    tenant: Any,
    grade: str,
    year: str,
    letter: str,
    apply: bool,
    out: Report,
    campus: str | None = None,
) -> Any:
    """The class of `grade` at the named campus for that year, made when it is not there. → its id, or None on a dry run that has no class yet."""
    campus_id = _campus_id(conn, tenant, grade, campus)
    y = conn.execute(
        "select id from academic_year where tenant_id = %s and label = %s", (tenant, year)
    ).fetchone()
    if y is None:
        out.lines.append(f"  would add the school year {year}")
        out.count("years added")
        if not apply:
            out.lines.append(f"  would add the class {grade}-{letter} for {year}")
            out.count("classes added")
            return None
        start = int(year[:4])
        y = db.one(
            conn,
            "insert into academic_year (tenant_id, label, starts_on, ends_on) values (%s,%s,%s,%s) returning id",
            (tenant, year, date(start, 4, 1), date(start + 1, 3, 31)),
        )
    c = conn.execute(
        "select sc.id, sc.campus_id, sc.section, cp.name from school_class sc join campus cp on cp.id = sc.campus_id"
        " where sc.tenant_id = %s and sc.academic_year_id = %s and sc.label = %s",
        (tenant, y["id"], grade),
    ).fetchone()
    if c is not None and c["campus_id"] != campus_id:
        raise ValueError(
            f"{grade} for {year} is already a class at {c['name']}: a school year has one class of a name (ADR 0110)"
        )
    if c is not None and c["section"] != letter:
        raise ValueError(
            f"{grade} for {year} is already a class at {c['name']} in section {c['section']}: "
            "a school year has one class of a name (ADR 0110)"
        )
    if c is None:
        out.lines.append(f"  would add the class {grade}-{letter} for {year}")
        out.count("classes added")
        if not apply:
            return None
        c = db.one(  # its label is what its children are called by: the grade (K2), as they always were
            conn,
            "insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section, label)"
            " values (%s,%s,%s,%s,%s,%s) returning id",
            (tenant, campus_id, y["id"], grade, letter, grade),
        )
    return c["id"]


def _same_person(conn: db.Conn, child_id: Any, row: Row, by: str) -> bool:
    who = conn.execute("select * from pii.read_child(%s, %s)", (child_id, by)).fetchone()
    born = conn.execute("select birthday from pii.child where child_id = %s", (child_id,)).fetchone()
    return bool(
        who
        and who["first_name"].lower() == row.first.lower()
        and who["last_name"].lower() == row.last.lower()
        and (row.born is None or born is None or born["birthday"] in (None, row.born))
    )


def _fill_birthday(conn: db.Conn, child_id: Any, born: date | None) -> None:
    """A child already there gets the list's birthday only where none is held; a blank never writes NULL over one."""
    if born is not None:
        conn.execute(
            "update pii.child set birthday = coalesce(birthday, %s) where child_id = %s",
            (born, child_id),
        )


def enrol_k2(
    conn: db.Conn,
    grade_name: str,
    path: Path,
    by: str,
    apply: bool,
    match_existing: bool = False,
    since: date | None = None,
    teacher: str | None = None,
    reason: str | None = None,
    letter: str = DEFAULT_LETTER,
    campus: str | None = None,
) -> Report:
    """`by` is the signer's email, refused before anything is read unless it is a member of staff; rows carry their id."""
    out = Report()
    who = signer.resolve(conn, by) if by.strip() or apply else ""
    today = settings.school_today(conn)
    since = since or today
    rows = read_list(path, today, out)
    tenant = _tenant(conn)
    grade = _grade(conn, tenant, grade_name)
    class_id = _class_ids(
        conn, tenant, grade, year_label(since), letter, apply and not out.refused, out, campus
    )
    actor = who or "engine enrol k2 (dry run)"
    plan: list[tuple[Row, Any, str]] = []  # the row, its existing child (or None), what to do
    for r in rows:
        child = conn.execute(
            "select id from child_now where tenant_id = %s and section = %s and roll_no = %s",
            (tenant, grade, r.roll),
        ).fetchone()
        if child is None:
            out.count("children added")
            plan.append((r, None, "new"))
            continue
        open_here = (
            class_id
            and conn.execute(
                "select 1 from enrolment where child_id = %s and class_id = %s and roll_no = %s and to_date is null",
                (child["id"], class_id, r.roll),
            ).fetchone()
        )
        if open_here and _same_person(conn, child["id"], r, actor):
            out.count("already there")
        elif match_existing and _same_person(conn, child["id"], r, actor):
            out.count("existing children enrolled")
            plan.append((r, child["id"], "existing"))
        else:
            out.refuse(
                f"line {r.line}: roll {r.roll} is already a different child in {grade}"
                + ("" if match_existing else " (if it is the same child, run again with --match-existing)")
            )
    if teacher:
        _plan_teacher(conn, tenant, grade, teacher, class_id, since, out, reason)
    if apply and not out.refused:
        for r, child_id, what in plan:
            if what == "new":
                child_id = db.one(conn, "insert into child (tenant_id) values (%s) returning id", (tenant,))[
                    "id"
                ]
                programme.place(conn, child_id, class_id, grade, who)
                conn.execute(
                    "insert into pii.child (tenant_id, child_id, first_name, last_name, birthday) values (%s,%s,%s,%s,%s)",
                    (tenant, child_id, r.first, r.last, r.born),
                )
            else:
                _fill_birthday(conn, child_id, r.born)
            conn.execute("select enrol_child(%s,%s,%s,%s,%s)", (child_id, class_id, r.roll, since, who))
        if teacher:
            _grant_teacher(conn, tenant, teacher, class_id, since, who, reason)
    return out


def _teacher(conn: db.Conn, tenant: Any, email: str) -> Any:
    return conn.execute(
        "select staff_id from pii.staff where tenant_id = %s and email = %s", (tenant, email.strip().lower())
    ).fetchone()


def _plan_teacher(
    conn: db.Conn,
    tenant: Any,
    grade: str,
    email: str,
    class_id: Any,
    since: date,
    out: Report,
    reason: str | None,
) -> None:
    person = _teacher(conn, tenant, email)
    if person is None:
        out.refuse("the class educator is not on the staff tables — run `engine staff import` first")
        return
    if class_id is None:
        out.count("class educators set")
        return
    holders = conn.execute(
        "select staff_id from staff_role_grant where school_class_id = %s and role_code = 'class_teacher'"
        " and (valid_to is null or valid_to > %s)",
        (class_id, since),
    ).fetchall()
    if any(h["staff_id"] == person["staff_id"] for h in holders):
        out.count("class educator already set")
    elif holders and not reason:
        out.refuse(
            f"warning: {grade} already has a class educator. To add this one as well, run again with"
            " --override-reason 'why' — the reason is kept"
        )
    else:
        out.count("class educators set")


def _grant_teacher(
    conn: db.Conn, tenant: Any, email: str, class_id: Any, since: date, by: str, reason: str | None
) -> None:
    person = _teacher(conn, tenant, email)
    held = conn.execute(
        "select 1 from staff_role_grant where staff_id = %s and school_class_id = %s and role_code = 'class_teacher'"
        " and valid_to is null",
        (person["staff_id"], class_id),
    ).fetchone()
    if not held:
        try:
            write.grant(conn, tenant, person["staff_id"], "class_teacher", since, by, class_id, reason)
        except psycopg.errors.RaiseException as e:
            raise ValueError(str(e.diag.message_primary)) from e
