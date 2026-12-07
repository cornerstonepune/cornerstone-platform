"""Rows the parent desk's tests build for themselves (School-OS F3, ADR 0145): a school of its own, two made-up families
(A with two parents and a child; B with one parent and a child), a payment for B, and four members of staff — a
coordinator (reads grievances), a special educator (the 'everything' group, but not named for grievances), a class
teacher, and nobody. Every person is made up; the caller's transaction is rolled back."""

import uuid

from engine.core import db
from tests import rows


def _one(c: db.Conn, sql: str, *args) -> uuid.UUID:
    return c.execute(sql, args).fetchone()["id"]


def _family(c: db.Conn, t, camp, tag: str, name: str, phones: tuple[str, ...]) -> dict:
    fam = _one(c, "insert into family (tenant_id) values (%s) returning id", t)
    child = _one(c, "insert into child (tenant_id, band, active) values (%s, 'K2', true) returning id", t)
    c.execute(
        "insert into pii.child (tenant_id, child_id, first_name, last_name) values (%s, %s, %s, 'Testfamily')",
        (t, child, f"{name}Child"),
    )
    c.execute(
        "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)", (child, t, fam)
    )
    parents = []
    for i, phone in enumerate(phones):
        par = _one(
            c,
            "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
            t,
            fam,
        )
        c.execute(
            "insert into pii.parent (tenant_id, parent_id, first_name, last_name, email, phone)"
            " values (%s, %s, %s, 'Testfamily', %s, %s)",
            (t, par, f"{name}Parent{i}", f"{name.lower()}{i}-{tag}@example.test", phone),
        )
        parents.append(par)
    return {"family": fam, "child": child, "parents": parents, "parent": parents[0]}


def a_desk_school(c: db.Conn) -> dict:
    """→ {c, tenant, slug, a, b, entry}: `a`/`b` from `_family`; `entry[who]` the sign-in id to ask as, for who in
    office, special, teacher."""
    tag = uuid.uuid4().hex[:8]
    t = _one(c, "insert into tenant (slug, name) values (%s, 'F3 desk') returning id", f"f3-{tag}")
    camp = _one(c, "select id from campus where tenant_id = %s and name = 'Gurukul'", t)
    year = _one(
        c,
        "insert into academic_year (tenant_id, label, starts_on, ends_on)"
        " values (%s, '2026-27', current_date - 100, current_date + 200) returning id",
        t,
    )
    cls = _one(
        c,
        "insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section)"
        " values (%s, %s, %s, 'K2', 'F') returning id",
        t, camp, year,
    )  # fmt: skip
    a = _family(c, t, camp, tag, "A", ("9000000101", "9000000102"))
    b = _family(c, t, camp, tag, "B", ("9000000201",))
    c.execute(
        "insert into enrolment (tenant_id, child_id, class_id, roll_no, from_date, recorded_by)"
        " values (%s, %s, %s, '1', current_date - 30, 'f3 desk')",
        (t, a["child"], cls),
    )
    plan = _one(c, "select id from fee_plan where tenant_id = %s and year_label = '2027-28'", t)
    for seq, amount, days in ((1, 10000, -5), (2, 7000, 30)):  # one due already, one to come
        c.execute(
            "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount,"
            " due_on, recorded_by) values (%s, %s, %s, %s, 'instalment', %s, 'Instalment', %s,"
            " current_date + %s, 'f3 desk')",
            (t, plan, a["family"], a["child"], seq, amount, days),
        )
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, recorded_by)"
        " values (%s, %s, 5000, current_date, 'transfer', 'f3 desk')",
        (t, b["family"]),
    )
    entry = {}
    for who, role, klass, kid in (
        ("office", "coordinator", None, None),
        ("special", "special_educator", None, a["child"]),  # held for one child, as the role requires
        ("teacher", "class_teacher", cls, None),
    ):
        staff = _one(
            c, "insert into staff (tenant_id, campus_id, active) values (%s, %s, true) returning id", t, camp
        )
        email = f"f3-{who}-{tag}@example.test"
        c.execute(
            "insert into pii.staff (tenant_id, staff_id, name, email) values (%s, %s, 'Made Up', %s)",
            (t, staff, email),
        )
        c.execute(
            "insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, child_id, valid_from,"
            " granted_by) values (%s, %s, %s, %s, %s, current_date - 30, 'f3 desk')",
            (t, staff, role, klass, kid),
        )
        entry[who] = rows.a_person(c, email, "Made Up", "educator", tenant=t)["ask_as"]
    return {"c": c, "tenant": t, "slug": f"f3-{tag}", "a": a, "b": b, "entry": entry}


def as_web(s: dict, who: str | None, query: str, args: tuple = ()) -> list[dict]:
    """Runs `query` the way the website does (role app_web; `who` signed in, or nobody) and rolls it back → its rows."""
    c = s["c"]
    with c.transaction(force_rollback=True):
        c.execute("set local role app_web")
        if who:
            c.execute("select set_config('app.staff_id', %s, true)", (s["entry"][who],))
        return c.execute(query, args).fetchall()


def file(s: dict, parent, kind: str, child=None, body: str = "Made-up words", dates: tuple = (None, None)):
    """Files one request through the door the site and the engine use, kept until the fixture rolls back → its id."""
    return (
        s["c"]
        .execute(
            "select pii.file_parent_request(%s, %s, %s, %s, %s, %s, 'page') as id",
            (parent, child, kind, body, *dates),
        )
        .fetchone()["id"]
    )


def enrol(s: dict, child) -> uuid.UUID:
    """Puts `child` in a class of its own (no educator holds it), from 30 days ago → the class's id."""
    c, t = s["c"], s["tenant"]
    camp, year = (
        c.execute("select campus_id, academic_year_id from school_class where tenant_id = %s limit 1", (t,))
        .fetchone()
        .values()
    )
    cls = _one(
        c,
        "insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section)"
        " values (%s, %s, %s, 'K2', %s) returning id",
        t, camp, year, uuid.uuid4().hex[:4],
    )  # fmt: skip
    c.execute(
        "insert into enrolment (tenant_id, child_id, class_id, roll_no, from_date, recorded_by)"
        " values (%s, %s, %s, '1', current_date - 30, 'f3 desk')",
        (t, child, cls),
    )
    return cls


def chat(s: dict, request, tenant=None, conversation: int = 1) -> None:
    """Records that `request` was posted into Chatwoot conversation `conversation` (of `tenant`, the school's if None)."""
    s["c"].execute(
        "insert into parent_request_chat (request_id, tenant_id, conversation) values (%s, %s, %s)",
        (request, tenant or s["tenant"], conversation),
    )
