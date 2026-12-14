"""One child admitted in the admissions portal, into the family record (ADR 0219).

The portal sends what its Admit form holds: the child, the school year, grade and campus they join, and one to three
parents. The family is found as the children file finds it (ADR 0143 and the importer's own code): any parent's mobile
already on record joins that family, so brothers and sisters link; a child is matched by name and birthday and never
made twice; anything the rules cannot decide goes on the exceptions list, never guessed. Daycare-only children are made
as `engine family tidy` makes them (ADR 0194). No money is written: the year's fee is raised as for any child.
The family is asked for the child's joining form (ADR 0231); nothing is sent.
Returns ids and reasons only, never a name, a phone or a date."""

from dataclasses import dataclass
from datetime import date
from typing import Any, TypedDict

from engine.core import db
from engine.family import importer, programme

DAYCARE_CAMPUS = "Neev"  # a daycare-only child naming no campus is Neev's, as tidy places one
NOTE = "Admitted in the admissions portal"  # set_by 'office' needs a note (year_programme check)
SLOTS = importer.PARENTS  # the importer's three parent slots, filled in order


@dataclass(frozen=True)
class Parent:
    first: str
    last: str = ""
    phone: str = ""
    email: str = ""
    relation: str = ""


@dataclass(frozen=True)
class Admission:
    first: str
    last: str
    birthday: date
    year: str  # the school year joined, as academic_year.label: '2027-28'
    grade: str | None  # grade.code; None = daycare only
    campus: str | None  # campus.name; None = the one campus that offers the grade
    daycare: bool
    joins_on: date | None
    parents: tuple[Parent, ...]


class Admitted(TypedDict):
    family: str
    child: str | None  # None when the child went on the exceptions list instead
    made: bool  # a new child row (False: an existing child was matched, or none was made)
    exceptions: list[str]  # reasons put on the exceptions list for the office


class Refused(ValueError):
    """The form's values are not the school's (unknown year, grade or campus): the portal shows this, no retry helps."""


def _cells(a: Admission) -> dict[str, str]:
    """The admission as a children-file row, so the importer's own rules read it."""
    cells = {
        "Child First Name": a.first.strip(),
        "Child Last Name": a.last.strip(),
        "Birthday": a.birthday.strftime("%d-%b-%Y"),  # the export's own way of writing a date
        "Programs": "",
        "Date of Joining": a.joins_on.strftime("%d-%b-%Y") if a.joins_on else "",
    }
    for slot in SLOTS:
        for f in importer.PARENT_FIELDS:
            cells[f"{slot} {f}"] = ""
    for slot, p in zip(SLOTS, a.parents, strict=False):
        cells.update(
            {
                f"{slot} First Name": p.first.strip(),
                f"{slot} Last Name": p.last.strip(),
                f"{slot} Email": p.email.strip(),
                f"{slot} Mobile": p.phone.strip(),
                f"{slot} Relation": p.relation.strip(),
            }
        )
    return cells


def _placed(run: importer._Run, a: Admission) -> programme.Placed:
    if a.grade is None:
        if not a.daycare:
            raise Refused("a child with no grade must be daycare")
        campus = a.campus or DAYCARE_CAMPUS
        if campus not in run.campus:
            raise Refused(f"no campus {campus}")
        return programme.Placed(None, campus, True)  # type: ignore[arg-type]  # daycare only: no grade (ADR 0194)
    if a.grade not in run.order:
        raise Refused(f"no grade {a.grade}")
    offered = sorted({w.campus for w in run.words.values() if w.grade == a.grade and w.campus})
    if a.campus:
        if a.campus not in offered:
            raise Refused(f"{a.campus} does not offer {a.grade}")
        return programme.Placed(a.grade, a.campus, a.daycare)
    if len(offered) != 1:
        raise Refused(f"say which campus: {a.grade} runs at {', '.join(offered) or 'no campus'}")
    return programme.Placed(a.grade, offered[0], a.daycare)


def _year(run: importer._Run, child: Any, year: Any, p: programme.Placed, a: Admission, intake: str) -> None:
    run.conn.execute(
        "insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, daycare,"
        " joined_on, intake, set_by, note, recorded_by) values (%s, %s, %s, %s, %s, %s, %s, %s, 'office', %s, %s)"
        " on conflict (child_id, academic_year_id) do nothing",
        (run.t, child, year, p.grade, run.campus[p.campus], p.daycare, a.joins_on, intake, NOTE, run.by),
    )


def _place(
    run: importer._Run, a: Admission, fam: Any, child: Any, placed: programme.Placed, year: Any
) -> bool:
    """The child in its family and placed for the year it joins (and the next, by the rule, when that is this year).
    → True when the child is already in another family (it stays there: ADR 0143 item 15)."""
    run.conn.execute(
        "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)"
        " on conflict (child_id) do nothing",
        (child, run.t, fam),
    )
    held = db.one(run.conn, "select family_id from family_child where child_id = %s", (child,))["family_id"]
    if year == run.this["id"]:
        _year(run, child, run.this["id"], placed, a, "new")
        later = placed if placed.grade is None else programme.next_year(placed, run.order, run.words)
        if isinstance(later, programme.Unplaced):
            run.exception(later.reason, family=fam, child=child, first=a.first.strip(), last=a.last.strip())
        else:
            _year(run, child, run.next_id, later, a, "continuing")
    else:
        _year(run, child, run.next_id, placed, a, "new")
    return held != fam


def _confirm_parents(run: importer._Run, cells: dict[str, str], fam: Any) -> None:
    """A family already in the record is never given a parent, a phone or an email from the portal: a form naming one
    of its numbers could otherwise give a stranger's email a parent's sign-in (ADR 0219 item 3a). A parent the record
    already holds (same number and name, or same name in the family) is left as it is; anyone else is listed for the
    office as `parent_to_confirm`, who adds them on the family page if they really are this family's."""
    for slot in SLOTS:
        first, last = cells[f"{slot} First Name"], cells[f"{slot} Last Name"]
        if not first:
            continue
        ph = programme.phone(cells[f"{slot} Mobile"])
        held = (
            ph
            and run.conn.execute(
                "select 1 from pii.parent pp join parent p on p.id = pp.parent_id where pp.tenant_id = %s and pp.phone = %s"
                " and p.family_id = %s and lower(btrim(pp.first_name)) = %s and lower(btrim(coalesce(pp.last_name, ''))) = %s",
                (run.t, ph, fam, first.lower(), last.lower()),
            ).fetchone()
        )
        named = run.conn.execute(
            "select 1 from pii.parent pp join parent p on p.id = pp.parent_id where p.family_id = %s"
            " and lower(btrim(pp.first_name)) = %s and lower(btrim(coalesce(pp.last_name, ''))) = %s",
            (fam, first.lower(), last.lower()),
        ).fetchone()
        if not held and not named:
            run.exception("parent_to_confirm", family=fam, first=first, last=last)


def _ask_joining_form(conn: db.Conn, tenant: Any, child: Any) -> None:
    """The family is asked for the child's joining form (ADR 0231): its parent page shows the form. Once per child;
    nothing is sent to anyone."""
    conn.execute(
        "insert into pii.joining_form (tenant_id, child_id, kind, via)"
        " select %s, %s, 'ask', 'admission'"
        " where not exists (select from pii.joining_form f where f.child_id = %s and f.kind = 'ask')",
        (tenant, child, child),
    )


def admit(conn: db.Conn, a: Admission, *, by: str) -> Admitted:
    """The admission into the record of the school `db.tenant_slug()` names, on `conn` (the caller's transaction).
    Raises `Refused` before writing anything when the year, grade or campus is not the school's."""
    if not a.first.strip() or not a.last.strip():
        raise Refused("the child needs a first and a last name")
    if not a.parents or not any(p.first.strip() for p in a.parents):
        raise Refused("at least one parent with a first name")
    if len(a.parents) > len(SLOTS):
        raise Refused(f"at most {len(SLOTS)} parents")
    run = importer._Run(conn, by)
    year = conn.execute(
        "select id from academic_year where tenant_id = %s and label = %s", (run.t, a.year)
    ).fetchone()
    if not year or year["id"] not in (run.this["id"], run.next_id):
        raise Refused(f"admissions are for this school year or the next, not {a.year}")
    placed = _placed(run, a)
    cells = _cells(a)
    if run.birthday(cells["Birthday"]) is None:  # read as the importer reads it, before anything is written
        raise Refused("the birthday is not one a child of this school could have")
    known = {
        r["id"] for r in conn.execute("select id from pii.family_exception where tenant_id = %s", (run.t,))
    }
    # one admission at a time: two leads for the same child never both find "no such child" and make it twice
    conn.execute("select pg_advisory_xact_lock(hashtext(%s))", (f"admissions_admit:{run.t}",))
    made_before = run.families_new
    (fam,), (two,), _ = run.families([(0, cells)])
    if run.families_new > made_before:
        run.parents(cells, fam)
    else:
        _confirm_parents(run, cells, fam)
    born = run.dates[0][0]
    same = run._named(cells["Child First Name"], cells["Child Last Name"], born)
    child, made = None, False
    first, last = cells["Child First Name"], cells["Child Last Name"]
    if len(same) > 1:
        run.exception("name_matches_two", family=fam, first=first, last=last)
    else:
        child = same[0] if same else run._make(placed.grade or "", first, last, born)
        made = not same
        two = _place(run, a, fam, child, placed, year["id"]) or two
        _ask_joining_form(conn, run.t, child)
    if two:
        run.exception("two_families", family=fam, child=child, first=first, last=last)
    exceptions = [
        r["reason"]
        for r in conn.execute(
            "select id, reason, family_id from pii.family_exception where tenant_id = %s order by created_at, id",
            (run.t,),
        )
        if r["id"] not in known and r["family_id"] in (fam, None)
    ]
    return Admitted(family=str(fam), child=str(child) if child else None, made=made, exceptions=exceptions)
