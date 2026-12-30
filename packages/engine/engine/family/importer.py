"""`engine family import`: the children file into the family record (docs/loop/notes/school-os.md §2, ADR 0143).

The file is the school's export (`private/children-details.csv`, never in git): a heading row, then one row a child. It
is read by code only; what this prints is counts and file row numbers, never a name, a phone, an email or a date.
Written to run twice: a second run of the same file changes nothing."""

import csv
import re
from datetime import date, datetime
from pathlib import Path
from typing import Any, TypedDict

import psycopg

from engine.core import db, people, settings
from engine.family import programme

HEADING_ROW = 5  # the export puts four lines of title above the headings
# the headings this reads, as the export writes them; a missing one stops the import before anything is written
CHILD = ("Child First Name", "Child Last Name", "Birthday", "Programs", "Date of Joining")
# each parent's headings: "<p> First Name", "<p> Last Name", "<p> Email", "<p> Mobile", "<p> Relation"
PARENTS = ("Parent1", "Parent2", "Guardian")
PARENT_FIELDS = ("First Name", "Last Name", "Email", "Mobile", "Relation")
EMAIL = re.compile(r".+@.+\..+")  # the shape pii.parent.email's check accepts
HYPHEN_MONTH = re.compile(r"(\d+)-([A-Za-z]+)-(\d+)")  # 05-Jun-2018: the one way the export writes a month

Row = tuple[int, dict[str, str]]  # the file row number and its cells by heading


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


def _read_rows(path: Path) -> list[Row]:
    """The children's rows; a file without every heading is refused before anything is written."""
    with Path(path).open(encoding="utf-8-sig", newline="") as f:
        lines = list(csv.reader(f))
    heading = [h.strip() for h in lines[HEADING_ROW - 1]] if len(lines) >= HEADING_ROW else []
    wanted = [*CHILD, *(f"{p} {f}" for p in PARENTS for f in PARENT_FIELDS)]
    if missing := [h for h in wanted if h not in heading]:
        raise ValueError(f"the file has no column {', '.join(missing)}")
    at = {h: heading.index(h) for h in wanted}
    rows: list[Row] = []
    for n, raw in enumerate(lines[HEADING_ROW:], start=HEADING_ROW + 1):
        cells = {h: raw[i].strip() if i < len(raw) else "" for h, i in at.items()}
        if cells["Child First Name"] or cells["Child Last Name"]:
            rows.append((n, cells))
    return rows


class _Run:
    """One import: the school's words, grades, campuses and two years, and the counts so far."""

    def __init__(self, conn: db.Conn, by: str) -> None:
        self.conn, self.by = conn, by
        self.t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        self.words = {
            r["word"]: programme.Word(r["grade_code"], r["campus"], r["daycare"])
            for r in conn.execute(
                "select w.word, w.grade_code, w.daycare, c.name as campus from programme_word w"
                " left join campus c on c.id = w.campus_id where w.tenant_id = %s",
                (self.t,),
            )
        }
        self.order = {
            r["code"]: r["ord"]
            for r in conn.execute("select code, ord from grade where tenant_id = %s", (self.t,))
        }
        self.campus = {
            r["name"]: r["id"]
            for r in conn.execute("select id, name from campus where tenant_id = %s", (self.t,))
        }
        self.today = settings.school_today(conn)
        self.this, self.next_id = self._years()
        self.unread = self.families_new = self.parents_new = self.made = 0
        self.touched: set[Any] = set()  # every active child a row names
        self.created: set[Any] = set()  # children this run made
        self.matched: set[Any] = set()  # children that existed before the run and a row matched
        self.dates: dict[int, tuple[date | None, date | None]] = {}

    def _years(self) -> tuple[dict[str, Any], Any]:
        this = self.conn.execute(
            "select id, starts_on, ends_on from academic_year where tenant_id = %s"
            " and %s between starts_on and ends_on order by starts_on desc limit 1",
            (self.t, self.today),
        ).fetchone()
        if not this:
            raise RuntimeError("the school has no academic year for today")
        nxt = self.conn.execute(
            "select id from academic_year where tenant_id = %s and starts_on > %s order by starts_on limit 1",
            (self.t, this["ends_on"]),
        ).fetchone() or db.one(
            self.conn,
            "insert into academic_year (tenant_id, label, starts_on, ends_on) values (%s,"
            " to_char(%s::date + 1, 'YYYY') || '-' || to_char(%s::date + 1 + interval '1 year', 'YY'),"
            " %s::date + 1, %s::date + 1 + interval '1 year' - interval '1 day') returning id",
            (self.t, *[this["ends_on"]] * 4),
        )
        return this, nxt["id"]

    def birthday(self, text: str) -> date | None:
        """The birthday the cell reads as, None (and counted) when it is not a date a child could have."""
        if text:
            try:
                return people.parse_birthday(HYPHEN_MONTH.sub(r"\1 \2 \3", text), self.today)
            except ValueError:
                self.unread += 1
        return None

    def joined(self, text: str) -> date | None:
        if text:
            for fmt in people.DATE_FORMATS:
                try:
                    return datetime.strptime(HYPHEN_MONTH.sub(r"\1 \2 \3", text), fmt).date()
                except ValueError:
                    pass
            self.unread += 1
        return None

    def exception(
        self, reason: str, *, row=None, family=None, child=None, first="", last="", text=""
    ) -> None:
        """One more name for the office; never the same reason for the same child (or name) twice, open or resolved."""
        first, last = first.strip(), last.strip()
        if child:
            same = self.conn.execute(
                "select 1 from pii.family_exception where tenant_id = %s and reason = %s and child_id = %s",
                (self.t, reason, child),
            )
        else:
            same = self.conn.execute(
                "select 1 from pii.family_exception where tenant_id = %s and reason = %s"
                " and lower(btrim(first_name)) = %s and lower(btrim(last_name)) = %s",
                (self.t, reason, first.lower(), last.lower()),
            )
        if not same.fetchone():
            self.conn.execute(
                "insert into pii.family_exception (tenant_id, family_id, child_id, source_row, first_name,"
                " last_name, programme_text, reason) values (%s, %s, %s, %s, %s, %s, %s, %s)",
                (self.t, family, child, row, first, last, text, reason),
            )

    def year(
        self, child: Any, year: Any, p: programme.Placed, joined: date | None, intake: str, set_by: str
    ) -> None:
        """A year's programme; one already there (the office's correction too) is never overwritten."""
        self.conn.execute(
            "insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, daycare,"
            " joined_on, intake, set_by, recorded_by) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"
            " on conflict (child_id, academic_year_id) do nothing",
            (self.t, child, year, p.grade, self.campus[p.campus], p.daycare, joined, intake, set_by, self.by),
        )

    def _named(self, first: str, last: str, born: date | None) -> list[Any]:
        """The school's active children with this name (and birthday, when both have one), each logged as read."""
        return [
            r["m"]
            for r in self.conn.execute(
                "select m from pii.match_child(%s, %s, %s, %s, %s) m", (self.t, first, last, born, self.by)
            )
        ]

    def _family_by_children(self, c: dict[str, str], born: date | None, *, by_name: bool = True) -> Any:
        """The family its child already has (name and birthday), else, when `by_name`, an exception with the name."""
        first, last = c["Child First Name"], c["Child Last Name"]
        found = self.conn.execute(
            "select family_id from family_child where child_id = any(%s) order by family_id limit 1",
            (self._named(first, last, born),),
        ).fetchone()
        if not found and by_name:
            found = self.conn.execute(
                "select family_id from pii.family_exception where tenant_id = %s and family_id is not null"
                " and lower(btrim(first_name)) = %s and lower(btrim(last_name)) = %s order by family_id limit 1",
                (self.t, first.lower(), last.lower()),
            ).fetchone()
        return found["family_id"] if found else None

    def families(self, rows: list[Row]) -> tuple[list[Any], list[bool], int]:
        """Each row's family, whether its numbers span two families, and the family count."""
        self.dates = {n: (self.birthday(c["Birthday"]), self.joined(c["Date of Joining"])) for n, c in rows}
        numbers = [[programme.phone(c[f"{p} Mobile"]) for p in PARENTS] for _, c in rows]
        groups = programme.families(numbers)
        family_of: list[Any] = [None] * len(rows)
        two: list[bool] = [False] * len(rows)
        for group in groups:
            known = [n for i in group for n in numbers[i] if n]
            held = self.conn.execute(
                "select distinct f.id, f.created_at from family f join parent p on p.family_id = f.id"
                " join pii.parent pp on pp.parent_id = p.id where pp.tenant_id = %s and pp.phone = any(%s)"
                " order by f.created_at, f.id",
                (self.t, known),
            ).fetchall()
            fid = None
            for i in group:  # a child the file names keeps its family, whatever the phones (ADR 0194 item 6)
                # a phone that found a family is not overruled by a name alone: only a known child (name and birthday)
                fid = fid or self._family_by_children(rows[i][1], self.dates[rows[i][0]][0], by_name=not held)
            if fid is None and held:
                fid = held[0]["id"]
            if fid is None:
                fid = db.one(self.conn, "insert into family (tenant_id) values (%s) returning id", (self.t,))[
                    "id"
                ]
                self.families_new += 1
            for i in group:
                family_of[i], two[i] = fid, len(held) > 1
        return family_of, two, len(groups)

    def parents(self, c: dict[str, str], fam: Any) -> None:
        for p in PARENTS:
            first, last, ph = c[f"{p} First Name"], c[f"{p} Last Name"], programme.phone(c[f"{p} Mobile"])
            if not first:
                continue
            fill = ph  # the number a parent found by name may be given
            if ph:
                holder = self.conn.execute(
                    "select lower(btrim(first_name)) as f, lower(btrim(last_name)) as l from pii.parent"
                    " where tenant_id = %s and phone = %s",
                    (self.t, ph),
                ).fetchone()
                if holder and (holder["f"], holder["l"]) == (first.lower(), last.lower()):
                    continue
                if holder:  # a household mobile: another person, who gets no number
                    ph = fill = None
            found = self.conn.execute(
                "select pp.parent_id, pp.phone from pii.parent pp join parent p on p.id = pp.parent_id"
                " where p.family_id = %s and lower(btrim(pp.first_name)) = %s and lower(btrim(pp.last_name)) = %s"
                " order by pp.parent_id limit 1",
                (fam, first.lower(), last.lower()),
            ).fetchone()
            if found:
                if fill and found["phone"] is None:
                    self.conn.execute(
                        "update pii.parent set phone = %s where parent_id = %s", (fill, found["parent_id"])
                    )
                continue
            merged = self.conn.execute(  # the same person under another spelling, already made one entry (ADR 0331)
                "select 1 from pii.parent_merge m join parent k on k.id = m.kept_id"
                " where k.family_id = %s and m.undone_at is null and lower(btrim(m.gone #>> '{names,first_name}')) = %s"
                " and lower(btrim(m.gone #>> '{names,last_name}')) = %s",
                (fam, first.lower(), last.lower()),
            )
            if merged.fetchone():
                continue
            email = c[f"{p} Email"].lower()
            pid = db.one(
                self.conn,
                "insert into parent (tenant_id, family_id, relation) values (%s, %s, %s) returning id",
                (self.t, fam, c[f"{p} Relation"]),
            )["id"]
            self.conn.execute(
                "insert into pii.parent (tenant_id, parent_id, first_name, last_name, email, phone)"
                " values (%s, %s, %s, %s, %s, %s)",
                (self.t, pid, first, last, email if EMAIL.fullmatch(email) else None, ph),
            )
            self.parents_new += 1

    def child(self, n: int, c: dict[str, str], fam: Any, two: bool) -> None:
        first, last, text = c["Child First Name"], c["Child Last Name"], c["Programs"]
        born, joined = self.dates[n]
        now = programme.read(text, self.words)
        same = self._named(first, last, born)
        self.touched.update(same)  # named by the file, whatever happens to the row
        child = None
        if isinstance(now, programme.Unplaced):
            self.exception(now.reason, row=n, family=fam, first=first, last=last, text=text)
        elif len(same) > 1:
            self.exception("name_matches_two", row=n, family=fam, first=first, last=last, text=text)
        else:
            child = same[0] if same else self._make(now.grade, first, last, born)
            if same and child not in self.created:
                self.matched.add(child)
            self.touched.add(child)
            self._place(n, c, fam, child, now, joined)
        if two:
            self.exception("two_families", row=n, family=fam, child=child, first=first, last=last, text=text)

    def _place(
        self, n: int, c: dict[str, str], fam: Any, child: Any, now: programme.Placed, joined: Any
    ) -> None:
        first, last, text = c["Child First Name"], c["Child Last Name"], c["Programs"]
        self.conn.execute(
            "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)"
            " on conflict (child_id) do nothing",
            (child, self.t, fam),
        )
        y = self.conn.execute("select family_id from family_child where child_id = %s", (child,)).fetchone()
        if y and y["family_id"] != fam:  # already in another family: it stays there, the office decides
            self.exception("two_families", row=n, family=fam, child=child, first=first, last=last, text=text)
        in_year = joined is not None and self.this["starts_on"] <= joined <= self.this["ends_on"]
        self.year(child, self.this["id"], now, joined, "new" if in_year else "continuing", "file")
        later = programme.next_year(now, self.order, self.words)
        if isinstance(later, programme.Unplaced):
            self.exception(later.reason, row=n, family=fam, child=child, first=first, last=last, text=text)
        else:
            self.year(child, self.next_id, later, joined, "continuing", "rule")

    def _make(self, grade: str, first: str, last: str, born: date | None) -> Any:
        child = db.one(self.conn, "insert into child (tenant_id) values (%s) returning id", (self.t,))["id"]
        self.conn.execute("select pii.add_child(%s, %s, %s, %s, %s)", (child, first, last, born, self.by))
        self.created.add(child)
        self.made += 1
        return child

    def not_in_file(self) -> None:
        for r in self.conn.execute(
            "select id from child where tenant_id = %s and active and not (id = any(%s)) order by id",
            (self.t, list(self.touched)),
        ).fetchall():
            who = db.one(self.conn, "select * from pii.read_child(%s, %s)", (r["id"], self.by))
            self.exception("not_in_file", child=r["id"], first=who["first_name"], last=who["last_name"])

    def counts(self, rows: int, families: int) -> Counts:
        c, t = self.conn, self.t
        return Counts(
            rows=rows,
            families=families,
            families_new=self.families_new,
            parents_new=self.parents_new,
            children_matched=len(self.matched),
            children_new=self.made,
            placed_next_year=db.one(
                c,
                "select count(*) as n from year_programme y join family_child f on f.child_id = y.child_id"
                " where f.tenant_id = %s and y.academic_year_id = %s",
                (t, self.next_id),
            )["n"],
            exceptions={
                r["reason"]: r["n"]
                for r in c.execute(
                    "select reason, count(*) as n from pii.family_exception"
                    " where tenant_id = %s and resolved_at is null group by reason",
                    (t,),
                )
            },
            exception_rows=[
                r["source_row"]
                for r in c.execute(
                    "select source_row from pii.family_exception where tenant_id = %s and resolved_at is null"
                    " and source_row is not null order by source_row",
                    (t,),
                )
            ],
            dates_unread=self.unread,
        )


def load(conn: db.Conn, path: Path, *, by: str, dry_run: bool = False, full: bool = False) -> Counts:
    """Reads the file at `path` into the record of the school `db.tenant_slug()` names, in one transaction on `conn`,
    rolled back when `dry_run`. `full`: the file is the whole school, so children it leaves out are listed. `by` is recorded as `recorded_by` / who did it. See ADR 0143 for every rule."""
    rows = _read_rows(path)
    with conn.transaction() as tx:
        run = _Run(conn, by)
        family_of, two, families = run.families(rows)
        for (n, c), fam, both in zip(rows, family_of, two, strict=True):
            run.parents(c, fam)
            run.child(n, c, fam, both)
        if full:  # a partial file says nothing about the children it leaves out
            run.not_in_file()
        counts = run.counts(len(rows), families)
        if dry_run:
            raise psycopg.Rollback(tx)
    return counts
