"""Rows and fakes the parent tickets' tests share (ADR 0233): a desk school (parent_desk_rows) with a second class and
its own educator, people who hold the head's, founder's and coordinator's roles today, and Chatwoot and the mailer
faked. Every person and word is made up; the caller's transaction is rolled back."""

import datetime as dt

from tests import parent_desk_rows as desk
from tests import rows

NOW = dt.datetime(2027, 3, 1, 4, 0, tzinfo=dt.UTC)  # Monday 2027-03-01, 09:30 on the school's clock


class Labels:
    """Chatwoot as the ticket story sees it: a chat's labels, by conversation (a chat nobody labelled has none)."""

    def __init__(self, labels=None):
        self.held = dict(labels or {})
        self.calls = 0

    def labels(self, conversation):
        self.calls += 1
        return list(self.held.get(conversation, []))


class FakeMail:
    """The mailer the tick sends through: keeps every message, says every address was sent to."""

    configured = True

    def __init__(self):
        self.sent: list[tuple[list[str], str, str]] = []

    def send(self, to, subject, body):
        self.sent.append((list(to), subject, body))
        return len(to)


def a_ticket_school(c):
    """The desk school plus: class K2 G with its own educator (`teacher2`), and the school's head, founder and a second
    coordinator holding their roles today (`holders[role]` → email)."""
    s = desk.a_desk_school(c)
    t = s["tenant"]
    camp, year = c.execute(
        "select campus_id, academic_year_id from school_class where tenant_id = %s limit 1", (t,)
    ).fetchone().values()  # fmt: skip
    g = c.execute(
        "insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section)"
        " values (%s, %s, %s, 'K2', 'G') returning id",
        (t, camp, year),
    ).fetchone()["id"]
    s["holders"] = {}
    for who, role, klass in (
        ("teacher2", "class_teacher", g),
        ("head", "head", None),
        ("founder", "founder", None),
    ):
        email = f"{who}-{s['slug']}@example.test"
        s["entry"][who] = rows.a_person(c, email, "Made Up", "educator", tenant=t)["ask_as"]
        c.execute(
            "insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, valid_from, granted_by)"
            " values (%s, %s, %s, %s, current_date - 30, 'tickets test')",
            (t, s["entry"][who], role, klass),
        )
        s["holders"][who] = email
    s["office_only"] = rows.a_person(c, f"office-{s['slug']}@example.test", "Made Up", "office", tenant=t)[
        "ask_as"
    ]
    return s


def as_staff(s: dict, who: str | None, sql: str, args: tuple = (), *, entry: str | None = None) -> list[dict]:
    """Runs `sql` as the website does (role app_web, `who` signed in) inside the school's transaction, and leaves the
    school's role as it was. A refusal raises with the transaction still usable."""
    c = s["c"]
    try:
        with c.transaction():
            c.execute("set local role app_web")
            c.execute("select set_config('app.staff_id', %s, true)", (entry or s["entry"][who],))
            done = c.execute(sql, args)
            return done.fetchall() if done.description else []
    finally:
        c.execute("reset role")


def events(s: dict, ticket) -> list[str]:
    """A ticket's story as kinds, oldest first."""
    return [
        r["kind"]
        for r in s["c"]
        .execute("select kind from ticket_event where ticket_id = %s order by at, created_at, id", (ticket,))
        .fetchall()
    ]


def levels(s: dict, ticket) -> list[tuple[str, int | None]]:
    """A ticket's story as (kind, level after), oldest first."""
    return [
        (r["kind"], r["level"])
        for r in s["c"]
        .execute(
            "select kind, level from ticket_event where ticket_id = %s order by at, created_at, id", (ticket,)
        )
        .fetchall()
    ]


def the_ticket(s: dict, conversation: int) -> dict:
    return (
        s["c"]
        .execute(
            "select * from ticket where tenant_id = %s and conversation = %s order by opened_at desc, created_at desc limit 1",
            (s["tenant"], conversation),
        )
        .fetchone()
    )
