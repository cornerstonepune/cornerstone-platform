"""`engine family import`: the children file into the family record (docs/loop/notes/school-os.md §2, ADR 0143).

The file is the school's export (`private/children-details.csv`, never in git): a heading row, then one row a child. It
is read by code only; what this prints is counts and file row numbers, never a name, a phone, an email or a date.
Written to run twice: a second run of the same file changes nothing."""

import csv
import re
from datetime import date, datetime
from pathlib import Path
from typing import TypedDict

import psycopg

from engine.core import db
from engine.family import programme

HEADING_ROW = 5  # the export puts four lines of title above the headings
# the headings this reads, as the export writes them; a missing one stops the import before anything is written
CHILD = ("Child First Name", "Child Last Name", "Birthday", "Programs", "Date of Joining")
# each parent's headings: "<p> First Name", "<p> Last Name", "<p> Email", "<p> Mobile", "<p> Relation"
PARENTS = ("Parent1", "Parent2", "Guardian")
PARENT_FIELDS = ("First Name", "Last Name", "Email", "Mobile", "Relation")
DATE_FORMATS = ("%d-%m-%Y", "%d/%m/%Y", "%Y-%m-%d", "%d-%b-%Y", "%d %b %Y")
EMAIL = re.compile(r".+@.+\..+")  # the shape pii.parent.email's check accepts


class Counts(TypedDict):
    rows: int  # children in the file
    families: int  # families the file forms
    families_new: int
    parents_new: int
    children_matched: int  # existing children found by name
    children_new: int
    placed_next_year: int  # children with next year's programme after the run
    exceptions: dict[str, int]  # open exceptions by reason after the run
    exception_rows: list[int]  # the file rows on the exceptions list (rows the office can look up), ascending
    dates_unread: int  # birthdays and joining dates the import could not read (kept blank, never guessed)


def load(conn: db.Conn, path: Path, *, by: str, dry_run: bool = False) -> Counts:
    """Reads the file at `path` into the record of the school `db.tenant_slug()` names, in one transaction on `conn`,
    rolled back when `dry_run`. `by` is recorded as `recorded_by` / who did it. See ADR 0143 for every rule."""
    with Path(path).open(encoding="utf-8-sig", newline="") as f:
        lines = list(csv.reader(f))
    heading = [h.strip() for h in lines[HEADING_ROW - 1]] if len(lines) >= HEADING_ROW else []
    wanted = [*CHILD, *(f"{p} {f}" for p in PARENTS for f in PARENT_FIELDS)]
    if missing := [h for h in wanted if h not in heading]:
        raise ValueError(f"the file has no column {', '.join(missing)}")
    at = {h: heading.index(h) for h in wanted}
    # (file row, cells by heading) for each child; a row without a child's name is skipped
    rows = []
    for n, raw in enumerate(lines[HEADING_ROW:], start=HEADING_ROW + 1):
        cells = {h: raw[i].strip() if i < len(raw) else "" for h, i in at.items()}
        if cells["Child First Name"] or cells["Child Last Name"]:
            rows.append((n, cells))

    unread = 0

    def when(text: str) -> date | None:
        nonlocal unread
        for fmt in DATE_FORMATS:
            try:
                return datetime.strptime(text, fmt).date()
            except ValueError:
                pass
        unread += bool(text)
        return None

    with conn.transaction() as tx:
        t = conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
        words = {
            r["word"]: programme.Word(r["grade_code"], r["campus"], r["daycare"])
            for r in conn.execute(
                "select w.word, w.grade_code, w.daycare, c.name as campus from programme_word w"
                " left join campus c on c.id = w.campus_id where w.tenant_id = %s",
                (t,),
            )
        }
        order = {
            r["code"]: r["ord"]
            for r in conn.execute("select code, ord from grade where tenant_id = %s", (t,))
        }
        campus = {
            r["name"]: r["id"] for r in conn.execute("select id, name from campus where tenant_id = %s", (t,))
        }
        this = conn.execute(
            "select id, starts_on, ends_on from academic_year where tenant_id = %s"
            " and internal.school_day(%s, now()) between starts_on and ends_on order by starts_on desc limit 1",
            (t, t),
        ).fetchone()
        if not this:
            raise RuntimeError("the school has no academic year for today")
        nxt = (
            conn.execute(
                "select id from academic_year where tenant_id = %s and starts_on > %s order by starts_on limit 1",
                (t, this["ends_on"]),
            ).fetchone()
            or conn.execute(
                "insert into academic_year (tenant_id, label, starts_on, ends_on) values (%s,"
                " to_char(%s::date + 1, 'YYYY') || '-' || to_char(%s::date + 1 + interval '1 year', 'YY'),"
                " %s::date + 1, %s::date + 1 + interval '1 year' - interval '1 day') returning id",
                (t, *[this["ends_on"]] * 4),
            ).fetchone()
        )

        def add_exception(reason, *, row=None, family=None, child=None, first="", last="", text=""):
            first, last = first.strip(), last.strip()
            same = (
                conn.execute(
                    "select 1 from pii.family_exception where tenant_id = %s and reason = %s and child_id = %s",
                    (t, reason, child),
                )
                if child
                else conn.execute(
                    "select 1 from pii.family_exception where tenant_id = %s and reason = %s"
                    " and lower(btrim(first_name)) = %s and lower(btrim(last_name)) = %s",
                    (t, reason, first.lower(), last.lower()),
                )
            ).fetchone()
            if not same:
                conn.execute(
                    "insert into pii.family_exception (tenant_id, family_id, child_id, source_row, first_name,"
                    " last_name, programme_text, reason) values (%s, %s, %s, %s, %s, %s, %s, %s)",
                    (t, family, child, row, first, last, text, reason),
                )

        def add_year(child, year, p, joined, intake, set_by):
            conn.execute(
                "insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, daycare,"
                " joined_on, intake, set_by, recorded_by) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"
                " on conflict (child_id, academic_year_id) do nothing",
                (t, child, year, p.grade, campus[p.campus], p.daycare, joined, intake, set_by, by),
            )

        # families: any parent's number joins rows; a number already on file names the family
        numbers = [[programme.phone(c[f"{p} Mobile"]) for p in PARENTS] for _, c in rows]
        groups = programme.families(numbers)
        family_of: dict[int, object] = {}
        families_new = 0
        for group in groups:
            known = [n for i in group for n in numbers[i] if n]
            found = (
                known
                and conn.execute(
                    "select p.family_id from parent p join pii.parent pp on pp.parent_id = p.id"
                    " where pp.tenant_id = %s and pp.phone = any(%s) limit 1",
                    (t, known),
                ).fetchone()
            )
            if found:
                fid = found["family_id"]
            else:
                fid = conn.execute(
                    "insert into family (tenant_id) values (%s) returning id", (t,)
                ).fetchone()["id"]
                families_new += 1
            family_of.update(dict.fromkeys(group, fid))

        parents_new = children_matched = children_new = 0
        touched = set()
        for i, (n, c) in enumerate(rows):
            fam = family_of[i]
            for p in PARENTS:
                first, last = c[f"{p} First Name"], c[f"{p} Last Name"]
                if not first:
                    continue
                ph = programme.phone(c[f"{p} Mobile"])
                has = (
                    conn.execute(
                        "select parent_id from pii.parent where tenant_id = %s and phone = %s", (t, ph)
                    )
                    if ph
                    else conn.execute(
                        "select pp.parent_id from pii.parent pp join parent p on p.id = pp.parent_id"
                        " where p.family_id = %s and lower(pp.first_name) = %s and lower(pp.last_name) = %s",
                        (fam, first.lower(), last.lower()),
                    )
                ).fetchone()
                if has:
                    continue
                email = c[f"{p} Email"].lower()
                pid = conn.execute(
                    "insert into parent (tenant_id, family_id, relation) values (%s, %s, %s) returning id",
                    (t, fam, c[f"{p} Relation"]),
                ).fetchone()["id"]
                conn.execute(
                    "insert into pii.parent (tenant_id, parent_id, first_name, last_name, email, phone)"
                    " values (%s, %s, %s, %s, %s, %s)",
                    (t, pid, first, last, email if EMAIL.fullmatch(email) else None, ph),
                )
                parents_new += 1

            first, last, text = c["Child First Name"], c["Child Last Name"], c["Programs"]
            born, joined = when(c["Birthday"]), when(c["Date of Joining"])
            now = programme.read(text, words)
            if isinstance(now, programme.Unplaced):
                add_exception(now.reason, row=n, family=fam, first=first, last=last, text=text)
                continue
            same = conn.execute(
                "select c.id from child c join pii.child p on p.child_id = c.id where c.tenant_id = %s"
                " and lower(btrim(p.first_name)) = %s and lower(btrim(p.last_name)) = %s"
                " and (%s::date is null or p.birthday is null or p.birthday = %s)",
                (t, first.lower(), last.lower(), born, born),
            ).fetchall()
            if len(same) > 1:
                add_exception("name_matches_two", row=n, first=first, last=last, text=text)
                continue
            if same:
                child = same[0]["id"]
                children_matched += 1
            else:
                child = conn.execute(
                    "insert into child (tenant_id, band) values (%s, %s) returning id", (t, now.grade)
                ).fetchone()["id"]
                conn.execute(
                    "insert into pii.child (tenant_id, child_id, first_name, last_name, birthday)"
                    " values (%s, %s, %s, %s, %s)",
                    (t, child, first, last, born),
                )
                children_new += 1
            touched.add(child)
            conn.execute(
                "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)"
                " on conflict (child_id) do nothing",
                (child, t, fam),
            )
            new = joined is not None and this["starts_on"] <= joined <= this["ends_on"]
            add_year(child, this["id"], now, joined, "new" if new else "continuing", "file")
            later = programme.next_year(now, order, words)
            if isinstance(later, programme.Unplaced):
                add_exception(later.reason, row=n, family=fam, child=child, first=first, last=last, text=text)
            else:
                add_year(child, nxt["id"], later, joined, "continuing", "rule")

        for r in conn.execute(
            "select c.id, p.first_name, p.last_name from child c join pii.child p on p.child_id = c.id"
            " where c.tenant_id = %s and c.active and not (c.id = any(%s))",
            (t, list(touched)),
        ).fetchall():
            add_exception("not_in_file", child=r["id"], first=r["first_name"], last=r["last_name"])

        counts = Counts(
            rows=len(rows),
            families=len(groups),
            families_new=families_new,
            parents_new=parents_new,
            children_matched=children_matched,
            children_new=children_new,
            placed_next_year=conn.execute(
                "select count(*) as n from year_programme y join family_child f on f.child_id = y.child_id"
                " where f.tenant_id = %s and y.academic_year_id = %s",
                (t, nxt["id"]),
            ).fetchone()["n"],
            exceptions={
                r["reason"]: r["n"]
                for r in conn.execute(
                    "select reason, count(*) as n from pii.family_exception"
                    " where tenant_id = %s and resolved_at is null group by reason",
                    (t,),
                )
            },
            exception_rows=[
                r["source_row"]
                for r in conn.execute(
                    "select source_row from pii.family_exception where tenant_id = %s and resolved_at is null"
                    " and source_row is not null order by source_row",
                    (t,),
                )
            ],
            dates_unread=unread,
        )
        if dry_run:
            raise psycopg.Rollback(tx)
    return counts
