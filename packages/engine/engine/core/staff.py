"""Who signs in to the website: the staff list, the database's alone (goals/ui4a-staff-and-search.yaml; CP-27 group 4).

Each person is a `staff` row (active, role) with the classes and subjects they teach as dated grants in
`staff_role_grant` (ADR 0073, D1, the grade follows from the class; the coordinator's classes are every class; read back
through `staff_list`, the website's one reader: ADR 0217) and its `pii.staff` row (name, email, the password hash the
website checks and when it was set). The seed holds no one, so no one's email is in the public repository; a person
is put on the list by `engine staff add`, run by Nimish on his own machine, and their password is typed there and
nowhere else. Taking a person off makes them inactive and clears their password; no one is ever deleted.
"""

import hashlib
from collections.abc import Sequence
from typing import Any

import psycopg
from psycopg.rows import dict_row

from engine.core import db, history, settings, signer, staff_write

# node's own scrypt cost, and what a hash with no `n` in it was made with.
NODE_DEFAULT_N = 16384


def staff_hash(password: str, salt: str, n: int = NODE_DEFAULT_N) -> str:
    """`scrypt$n$salt$hash` exactly as `apps/web/lib/auth.ts` checks it: r=8, p=1, 64 bytes, and the hex salt used as
    TEXT, not decoded — node takes a string salt as its UTF-8 bytes, and decoding it here would make every password
    look wrong. `n` is how hard it is hashed, written beside the hash so it can be raised later without locking
    anyone out; the website's `password.scrypt_n` row says what a new password gets, and `scrypt$salt$hash` with no
    `n` (every hash made before 2026-10-26) is node's own default."""
    digest = hashlib.scrypt(password.encode(), salt=salt.encode(), n=n, r=8, p=1, dklen=64, maxmem=1152 * n)
    return f"scrypt${n}${salt}${digest.hex()}"


def staff(conn: db.Conn) -> list[dict[str, Any]]:
    """Everyone who may sign in, in the order they were put on: id, email, name, role, password (the hash, or None),
    password_set_at, classes, subjects (the classes and subjects from today's grants, as the website reads them)."""
    return [dict(r) for r in conn.execute("select * from staff_list(%s)", (db.tenant_slug(),)).fetchall()]


def hold(conn: db.Conn) -> None:
    """The school's staff rows held for this transaction, so two writers of the list take turns (a command reads the
    list, decides, then writes; the website writes one person in one statement)."""
    conn.execute(
        "select 1 from staff where tenant_id = (select id from tenant where slug = %s) for update",
        (db.tenant_slug(),),
    )


def roles(conn: db.Conn) -> set[str]:
    """The roles a person may hold: those the school's decisions name (`people.decides`), those held for one campus
    (`people.campus_roles`), and any someone on the list already holds. A row, not a list in code."""
    decides: dict[str, list[str]] = settings.config(conn, "people.decides", {})
    named = {r for who in decides.values() for r in who} | set(
        settings.config(conn, "people.campus_roles", [])
    )
    return named | {str(s["role"]) for s in staff(conn)}


def put(conn: db.Conn, person: dict[str, Any]) -> None:
    """`person` (as `staff` gives one: email, name, role, password, classes, subjects) on the list exactly as given:
    someone with that email already (on the list, or taken off it before) is updated, keeping their id and when their
    password was set; anyone else is added. No one else is touched."""
    email = str(person["email"]).strip().lower()
    campus = person.get("campus")  # a campus's name; none: the first, as every member of staff has been
    had = conn.execute(
        "select p.staff_id, p.password_hash from pii.staff p"
        " where p.tenant_id = (select id from tenant where slug = %s) and p.email = %s",
        (db.tenant_slug(), email),
    ).fetchone()
    if had is None:
        sid = db.one(
            conn,
            "insert into staff (tenant_id, campus_id, role_code)"
            " select t.id, (select id from campus where tenant_id = t.id and (name = %s::text or %s::text is null)"
            " order by created_at, name limit 1), %s from tenant t where t.slug = %s returning id",
            (campus, campus, person["role"], db.tenant_slug()),
        )["id"]
        conn.execute(
            "insert into pii.staff (tenant_id, staff_id, name, email, password_hash)"
            " select tenant_id, id, %s, %s, %s from staff where id = %s",
            (str(person["name"]).strip(), email, person.get("password") or None, sid),
        )
    else:
        sid = had["staff_id"]
        conn.execute(  # someone taken off and put back is put on the list again, last
            "update staff set role_code = %s,"
            " created_at = case when active then created_at else clock_timestamp() end, active = true where id = %s",
            (person["role"], sid),
        )
        conn.execute(
            "update pii.staff set name = %s, password_hash = %s where staff_id = %s",
            (str(person["name"]).strip(), person.get("password") or None, sid),
        )
    if (
        "classes" in person or "subjects" in person
    ):  # a person given without classes keeps the grants they hold
        teach(conn, sid, person.get("classes") or [], person.get("subjects") or [])


def teach(conn: db.Conn, staff_id: Any, classes: Sequence[str], subjects: Sequence[str]) -> None:
    """The person's class grants made to say exactly these classes and subjects, from the school's today: a class and
    subjects is that subject in that class (`subject_educator`), a class and no subject its class teacher
    (`class_teacher`), as the website gives them. A grant no longer said ends today (grants are never deleted); one
    still said is left as it is."""
    wanted = {(c, s) for c in classes for s in (list(subjects) or [None])}
    cur = conn.cursor(row_factory=dict_row)  # a proof's connection may give tuples
    day = cur.execute(
        "select internal.school_day(tenant_id, now()) as d from staff where id = %s", (staff_id,)
    ).fetchone()
    if day is None:
        return
    today: Any = day["d"]
    held: list[dict[str, Any]] = cur.execute(
        "select g.id, sc.label, g.subject_code from staff_role_grant g"
        " join role ro on ro.tenant_id = g.tenant_id and ro.code = g.role_code and ro.access_group = 'own_classes'"
        " join school_class sc on sc.id = g.school_class_id"
        " where g.staff_id = %s and g.valid_from <= %s and (g.valid_to is null or g.valid_to > %s)",
        (staff_id, today, today),
    ).fetchall()
    for g in held:
        if (g["label"], g["subject_code"]) not in wanted:
            cur.execute("update staff_role_grant set valid_to = %s where id = %s", (today, g["id"]))
    have = {(g["label"], g["subject_code"]) for g in held}
    for label, subject in sorted(wanted - have, key=str):
        cur.execute(
            "insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, subject_code, valid_from,"
            " granted_by) select s.tenant_id, s.id, %s, sc.id, %s, %s, 'engine staff' from staff s"
            " join school_class sc on sc.tenant_id = s.tenant_id and sc.label = %s"
            " join academic_year y on y.id = sc.academic_year_id and %s between y.starts_on and y.ends_on"
            " where s.id = %s",
            (
                "class_teacher" if subject is None else "subject_educator",
                subject,
                today,
                label,
                today,
                staff_id,
            ),
        )


def take_off(conn: db.Conn, email: str) -> None:
    """`email` can no longer sign in: inactive, no password. What they did stays theirs (their id is kept)."""
    conn.execute(
        "update pii.staff set password_hash = null, password_set_at = null"
        " where tenant_id = (select id from tenant where slug = %s) and email = %s",
        (db.tenant_slug(), email.strip().lower()),
    )
    conn.execute(
        "update staff set active = false where id in (select staff_id from pii.staff"
        " where tenant_id = (select id from tenant where slug = %s) and email = %s)",
        (db.tenant_slug(), email.strip().lower()),
    )


def classes(conn: db.Conn, wanted: Sequence[str]) -> list[str]:
    """The classes named, each once and in order, every one a class a child still in school is in; a typed class that
    is no class refuses them all, so a slip never narrows someone to a class that is not there."""
    named = sorted({c.strip() for c in wanted if c.strip()})
    there = {
        r["section"] for r in conn.execute("select distinct section from child_now where active").fetchall()
    }
    missing = [c for c in named if c not in there]
    if missing:
        raise ValueError(f"no child is in class {', '.join(missing)} — nothing changed")
    return named


def campuses_of(conn: db.Conn, staff_id: Any) -> list[str]:
    """The campuses (names) a person acts for: a role held for one campus (`people.campus_roles`) is that campus alone;
    anyone else is the campuses of the classes they teach, and every campus when they teach none (as the list says)."""
    me = conn.execute(
        "select s.role_code, coalesce(l.classes, '{}') as classes, c.name from staff s"
        " join campus c on c.id = s.campus_id left join staff_list(%s) l on l.id = s.id where s.id = %s",
        (db.tenant_slug(), staff_id),
    ).fetchone()
    if me is None:
        return []
    if me["role_code"] in settings.config(conn, "people.campus_roles", []):
        return [me["name"]]
    by_class = conn.execute(
        "select distinct c.name from school_class k join campus c on c.id = k.campus_id where k.label = any(%s) order by c.name",
        (list(me["classes"] or []),),
    ).fetchall()
    return [r["name"] for r in by_class] or [
        r["name"] for r in conn.execute("select name from campus order by name").fetchall()
    ]


def add(
    conn: db.Conn,
    email: str,
    name: str,
    role: str,
    password: str,
    teaches: Sequence[str] = (),
    campus: str | None = None,
) -> dict[str, Any]:
    """→ the person as put on the list. Refuses an email already on it, a role no decision names, a class no child is
    in, a campus that is none, and a role held for one campus given with no campus, changing nothing. A campus named
    is kept in the history (`change_log`)."""
    email = email.strip().lower()
    people = staff(conn)
    if any(s["email"].lower() == email for s in people):
        raise ValueError(f"{email} is already on the staff list — nothing changed")
    if role not in roles(conn):
        raise ValueError(f"no one holds the role {role!r}: it is one of {', '.join(sorted(roles(conn)))}")
    if role in settings.config(conn, "people.campus_roles", []) and not campus:
        raise ValueError(f"{role} is held for one campus: name it (--campus)")
    if campus and conn.execute("select 1 from campus where name = %s", (campus,)).fetchone() is None:
        raise ValueError(f"no campus called {campus!r}")
    person = {
        "campus": campus,
        "email": email,
        "name": name.strip(),
        "role": role,
        "password": password,
        "classes": classes(conn, teaches),
    }
    put(conn, person)
    if campus:
        who = db.one(conn, "select staff_id, tenant_id from pii.staff where email = %s", (email,))
        history.keep(
            conn,
            who["tenant_id"],
            ("staff", str(who["staff_id"]), "campus"),
            None,
            {"role": role, "campus": campus},
            "engine staff add",
        )
    return person


def set_classes(conn: db.Conn, email: str, teaches: Sequence[str]) -> dict[str, Any]:
    """→ the person with the classes they now teach. Refuses someone not on the list and a class no child is in."""
    me = next((s for s in staff(conn) if s["email"].lower() == email.strip().lower()), None)
    if me is None:
        raise ValueError(
            f"{email} is not on the staff list — nothing changed (engine staff add puts them on)"
        )
    me["classes"] = classes(conn, teaches)
    put(conn, me)
    return me


def give_role(conn: db.Conn, email: str, role: str, by: str) -> None:
    """Give the person with this email a role besides the one they have, from today (the co-founders: `founder`), signed by the
    member of staff whose email is `by`. Refuses a person not on the list, a role that is none, and a role they already hold."""
    person = conn.execute(
        "select staff_id, tenant_id from pii.staff where email = %s", (email.strip().lower(),)
    ).fetchone()
    if person is None:
        raise ValueError("no one on the staff list has that email")
    if (
        conn.execute(
            "select 1 from role where tenant_id = %s and code = %s", (person["tenant_id"], role)
        ).fetchone()
        is None
    ):
        raise ValueError(f"no role is called {role!r}")
    try:
        with conn.transaction():
            staff_write.grant(
                conn,
                person["tenant_id"],
                person["staff_id"],
                role,
                settings.school_today(conn),
                signer.resolve(conn, by),
            )
    except psycopg.errors.RaiseException as no:
        raise ValueError(str(no.diag.message_primary)) from no
