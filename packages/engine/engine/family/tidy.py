"""`engine family tidy`: make the family record the one list (ADR 0194 item 5). Dry run unless `apply`; one transaction;
counts and class labels only, never a name. A second run changes nothing."""

from typing import Any, NotRequired, TypedDict

import psycopg
from psycopg import sql

from engine.core import db, settings

DAYCARE_DEFAULT_CAMPUS = "Neev"  # a daycare line naming no campus ("Daycare") is Neev's
RESOLVED = "made into a child by engine family tidy"


class Counts(TypedDict):
    daycare_children_made: int  # open daycare_only lines made into children
    classes_made: list[str]  # labels of the classes made, sorted
    children_enrolled: int  # graded children with no class, now in one
    children_moved: int  # children whose class or band disagreed with this year's programme
    junk_deleted: int  # inactive children nothing referenced
    refused: NotRequired[
        dict[str, int]
    ]  # reason → children `move_child` or the campus rule left alone; absent when none


class _Tidy:
    def __init__(self, conn: db.Conn, by: str) -> None:
        self.conn, self.by = conn, by
        self.t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        this = conn.execute(
            "select id, starts_on, ends_on from academic_year where tenant_id = %s"
            " and %s between starts_on and ends_on order by starts_on desc limit 1",
            (self.t, settings.school_today(conn)),
        ).fetchone()
        if not this:
            raise RuntimeError("the school has no academic year for today")
        self.this, self.starts = this["id"], this["starts_on"]
        nxt = conn.execute(
            "select id from academic_year where tenant_id = %s and starts_on > %s order by starts_on limit 1",
            (self.t, this["ends_on"]),
        ).fetchone()
        self.next = nxt["id"] if nxt else None
        self.campus = {
            r["name"]: r["id"]
            for r in conn.execute("select id, name from campus where tenant_id = %s", (self.t,))
        }
        self.made: list[str] = []
        self.refused: dict[str, int] = {}

    def _refuse(self, why: str) -> None:
        self.refused[why] = self.refused.get(why, 0) + 1

    def _by_name(self, kids: list[Any]) -> list[Any]:
        """`kids` in roll order: first name, last name, then id. Names come only through the logged `pii.read_child`
        (the engine has no grant on `pii.child`)."""

        def key(k: Any) -> tuple[str, str, str]:
            r = db.one(self.conn, "select * from pii.read_child(%s, %s)", (k["id"], self.by))
            return ((r["first_name"] or "").lower(), (r["last_name"] or "").lower(), str(k["id"]))

        return sorted(kids, key=key)

    def daycare(self) -> int:
        lines = self.conn.execute(
            "select id, family_id, first_name, last_name, programme_text from pii.family_exception"
            " where tenant_id = %s and reason = 'daycare_only' and resolved_at is null and family_id is not null"
            " order by created_at, id",
            (self.t,),
        ).fetchall()
        made = 0
        for ln in lines:
            text = ln["programme_text"].lower()
            name = next((n for n in self.campus if n.lower() in text), DAYCARE_DEFAULT_CAMPUS)
            # a child of this family already has the name (an earlier line too): the line is that child, not a new one
            same = self.conn.execute(
                "select f.child_id from pii.match_child(%s, %s, %s, null, %s) m"
                " join family_child f on f.child_id = m and f.family_id = %s limit 1",
                (self.t, ln["first_name"], ln["last_name"], self.by, ln["family_id"]),
            ).fetchone()
            if same:
                kid = same["child_id"]
            else:
                made += 1
                kid = db.one(self.conn, "insert into child (tenant_id) values (%s) returning id", (self.t,))[
                    "id"
                ]
                self.conn.execute(
                    "select pii.add_child(%s, %s, %s, null, %s)",
                    (kid, ln["first_name"], ln["last_name"], self.by),
                )
                self.conn.execute(
                    "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)",
                    (kid, self.t, ln["family_id"]),
                )
                for year, set_by in ((self.this, "file"), (self.next, "rule")):
                    if year:
                        self.conn.execute(
                            "insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id,"
                            " daycare, intake, set_by, recorded_by)"
                            " values (%s, %s, %s, null, %s, true, 'continuing', %s, %s)",
                            (self.t, kid, year, self.campus[name], set_by, self.by),
                        )
            self.conn.execute(
                "update pii.family_exception set child_id = %s, resolved_at = now(), resolved_by = %s,"
                " resolved_note = %s where id = %s",
                (kid, self.by, RESOLVED, ln["id"]),
            )
        return made

    def _class(self, grade: str, campus: Any) -> str:
        """The label of this year's class of `grade` on `campus`; made when there is none."""
        found = self.conn.execute(
            "select label from school_class where tenant_id = %s and academic_year_id = %s and grade_code = %s"
            " and campus_id = %s order by created_at, id limit 1",
            (self.t, self.this, grade, campus),
        ).fetchone()
        if found:
            return found["label"]
        name = next(n for n, i in self.campus.items() if i == campus)
        label = f"{grade} {name}"
        self.conn.execute(
            "insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section, label)"
            " values (%s, %s, %s, %s, %s, %s)",
            (self.t, campus, self.this, grade, name, label),
        )
        self.made.append(label)
        return label

    def _roll(self, label: str) -> str:
        return str(
            db.one(
                self.conn,
                "select coalesce(max(e.roll_no::int), 0) + 1 as n from enrolment e join school_class s on s.id = e.class_id"
                " where s.tenant_id = %s and s.academic_year_id = %s and s.label = %s and e.to_date is null"
                " and e.roll_no ~ '^[0-9]{1,8}$'",
                (self.t, self.this, label),
            )["n"]
        )

    def _move(self, child: Any, grade: str, label: str, roll: str, why: str, on: Any = None) -> str | None:
        """None when moved, else the reason `move_child` refused. `on` dates the move (noon of that school day);
        None is now."""
        r = db.one(
            self.conn,
            "select public.move_child(%s, %s, %s, %s, %s, %s,"
            " coalesce(%s::date + time '12:00', now())::timestamptz) as r",
            (child, grade, label, roll, self.by, why, on),
        )
        return None if r["r"]["moved"] else str(r["r"].get("refused", "refused"))

    _KIDS = (
        "select c.id, y.grade_code, y.campus_id, c.band, s.grade_code as class_grade, s.campus_id as class_campus,"
        " s.label, e.roll_no"
        " from child c join year_programme y on y.child_id = c.id and y.academic_year_id = %s"
        " left join enrolment e on e.child_id = c.id and e.to_date is null"
        " left join school_class s on s.id = e.class_id"
        " where c.tenant_id = %s and c.active and y.grade_code is not null"
    )

    def enrol(self) -> int:
        kids = self.conn.execute(self._KIDS + " and e.id is null", (self.this, self.t)).fetchall()
        n = 0
        for k in self._by_name(kids):
            label = self._class(k["grade_code"], k["campus_id"])
            why = self._move(
                k["id"],
                k["grade_code"],
                label,
                self._roll(label),
                "tidy: enrolled in this year's class",
                self.starts,  # in school all year: a first class from the year's start keeps their attendance
            )
            if why:
                self._refuse(why)
            else:
                n += 1
        return n

    def fix(self) -> int:
        kids = self.conn.execute(
            self._KIDS
            + " and e.id is not null and (s.grade_code <> y.grade_code or c.band is distinct from y.grade_code)",
            (self.this, self.t),
        ).fetchall()
        n = 0
        for k in self._by_name(kids):
            if k["class_grade"] == k["grade_code"]:  # the band alone: keep the class and the roll
                label, roll = k["label"], k["roll_no"]
            elif (
                k["class_campus"] != k["campus_id"]
            ):  # a class on another campus is the office's to move, not ours
                self._refuse("other_campus")
                continue
            else:
                label = self._class(k["grade_code"], k["campus_id"])
                roll = self._roll(label)
            why = self._move(
                k["id"], k["grade_code"], label, roll, "tidy: made to agree with this year's programme"
            )
            if why:
                self._refuse(why)
            else:
                n += 1
        return n

    def junk(self) -> int:
        ids = unreferenced(self.conn, self.t)
        if not ids:
            return 0
        self.conn.execute("delete from child where id = any(%s)", (ids,))
        return len(ids)


def unreferenced(conn: db.Conn, tenant: Any) -> list[Any]:
    """The inactive children of `tenant` that no table refers to: every foreign key to `child`, read from the
    catalogue (`pii.child`, which goes with its child by cascade, excepted)."""
    refs = conn.execute(
        "select distinct n.nspname as s, r.relname as t, a.attname as c from pg_constraint k"
        " join pg_class r on r.oid = k.conrelid join pg_namespace n on n.oid = r.relnamespace"
        " join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any(k.conkey)"
        " where k.contype = 'f' and k.confrelid = 'public.child'::regclass and k.conrelid <> 'pii.child'::regclass"
    ).fetchall()
    none = sql.SQL(" and ").join(
        sql.SQL("not exists (select 1 from {}.{} x where x.{} = c.id)").format(
            sql.Identifier(r["s"]), sql.Identifier(r["t"]), sql.Identifier(r["c"])
        )
        for r in refs
    )
    q = sql.SQL("select c.id from child c where c.tenant_id = %s and not c.active and ") + none
    return [r["id"] for r in conn.execute(q, (tenant,))]


def run(conn: db.Conn, *, by: str, apply: bool) -> Counts:
    """One transaction on `conn`, rolled back unless `apply`. In order: daycare-only lines become children; graded
    children with no class are enrolled (classes made as needed); class or band that disagrees with this year's
    programme is moved to agree; inactive children nothing references are deleted. See ADR 0194."""
    with conn.transaction() as tx:
        t = _Tidy(conn, by)
        got = Counts(
            daycare_children_made=t.daycare(),
            classes_made=[],
            children_enrolled=t.enrol(),
            children_moved=t.fix(),
            junk_deleted=t.junk(),
        )
        got["classes_made"] = sorted(t.made)
        if t.refused:
            got["refused"] = dict(sorted(t.refused.items()))
        if not apply:
            raise psycopg.Rollback(tx)
    return got
