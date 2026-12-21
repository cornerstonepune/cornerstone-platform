"""SO-care, the office's side (ADRs 0157, 0159): a month of daycare bookings, one row per child, for the office's desk
and the daycare staff's list. Reads only. The money rules are the database's (`care_book`, `pii.parent_book_care`,
`pii.parent_claim_payment`, `payment_claim_decide`): nothing here books, charges or pays.

No names: a row carries the child's id; the site reads names through `pii.read_child`. A standing version: the latest
of its child and month (no version supersedes it)."""

import re
from datetime import date, time, timedelta
from decimal import Decimal
from typing import Literal, TypedDict

from engine.core import db, settings

Payment = Literal["Paid", "Checking", "Not paid"]


class Slot(TypedDict):
    weekday: int  # ISO: Monday 1 .. Friday 5
    starts_at: time
    ends_at: time


class BookingRow(TypedDict):
    child_id: str
    campus: str  # the campus's name
    week: str  # week_text() of the version's slots
    hours_a_day: Decimal
    fee: Decimal
    payment: Payment
    booking_id: str  # the standing version, which the desk's late-fee press names
    late_fee: (
        Decimal  # what pressing "Late fee" would charge today (`care_late_fee_due`); 0 = nothing to press
    )
    not_enlisted: bool  # unpaid after the 10th (ADR 0174 item 2)


class Month(TypedDict):
    month: str  # YYYY-MM
    rows: list[BookingRow]
    not_rebooked: list[str]  # child ids


_DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri")
_Range = tuple[time, time]


def first_of(text: str) -> date:
    """`2027-01` → the 1st of that month; anything else raises ValueError with the office's words."""
    try:
        if not re.fullmatch(r"\d{4}-\d{2}", text):
            raise ValueError
        return date(int(text[:4]), int(text[5:]), 1)
    except ValueError:
        raise ValueError("a month is YYYY-MM, like 2027-01") from None


def _clock(t: time) -> str:
    return f"{t.hour % 12 or 12}" + (f":{t.minute:02d}" if t.minute else "")


def _days(days: list[int]) -> str:
    parts: list[str] = []
    run = [days[0]]
    for d in [*days[1:], 0]:
        if d == run[-1] + 1:
            run.append(d)
            continue
        parts += (
            [f"{_DAYS[run[0] - 1]}–{_DAYS[run[-1] - 1]}"] if len(run) > 2 else [_DAYS[x - 1] for x in run]
        )
        run = [d]
    return "/".join(parts)


def _groups(by_day: dict[int, tuple]) -> list[tuple[list[int], tuple]]:
    out: dict[tuple, list[int]] = {}
    for d in sorted(by_day):
        out.setdefault(by_day[d], []).append(d)
    return [(days, key) for key, days in out.items()]


_STANDING = (
    "select b.id, b.child_id, b.hours_a_day, b.fee, campus.name as campus, f.family_id from care_booking b"
    " join campus on campus.id = b.campus_id join family_child f on f.child_id = b.child_id"
    " where b.tenant_id = %s and b.month = %s"
    " and not exists (select 1 from care_booking n where n.supersedes = b.id)"
)


def week_text(slots: list[Slot]) -> str:
    """A version's week in the office's words. Pure. Per weekday, its ranges in start order: the day's span is (first
    start, last end) and its breaks the gaps between consecutive ranges. Weekdays with the same span are one group,
    written `<days> <start>–<end>`; then weekdays with the same breaks (only days that have any) are one group, written
    `<days> break <start>–<end>` (several breaks of one day joined with " and "). Groups are in order of their first
    weekday, spans before breaks, joined with ", ".
    Days: a run of three or more consecutive weekdays is `Mon–Wed`; otherwise days are joined with "/" (`Tue/Thu`,
    `Mon/Tue`); a mix is both (`Mon–Wed/Fri`). Times: 12-hour clock without am/pm, minutes only when not :00
    (13:30 → `1:30`, 15:00 → `3`, 09:30 → `9:30`, 12:00 → `12`). The dash is "–" (U+2013). No slots → "".
    Riya's January: Mon/Wed/Fri 13:30–17:30, Tue/Thu 13:30–15:00 and 16:00–17:30 → "Mon–Fri 1:30–5:30, Tue/Thu break 3–4"."""
    days: dict[int, list[_Range]] = {}
    for sl in sorted(slots, key=lambda x: (x["weekday"], x["starts_at"])):
        days.setdefault(sl["weekday"], []).append((sl["starts_at"], sl["ends_at"]))
    spans = {d: ((r[0][0], r[-1][1]),) for d, r in days.items()}
    gaps = {d: tuple((a[1], b[0]) for a, b in zip(r, r[1:])) for d, r in days.items() if len(r) > 1}
    out = [f"{_days(ds)} {_clock(k[0][0])}–{_clock(k[0][1])}" for ds, k in _groups(spans)]
    out += [
        f"{_days(ds)} break " + " and ".join(f"{_clock(a)}–{_clock(b)}" for a, b in k)
        for ds, k in _groups(gaps)
    ]
    return ", ".join(out)


def month(conn: db.Conn, tenant: db.Id, first: date, today: date | None = None) -> Month:
    """The month (`first` is its 1st) at school `tenant`: one row per child whose standing version for the month is
    `booked`, in order of campus name, then child id; and `not_rebooked`, the children (sorted ids) whose standing
    version for the month before is `booked` and who have no standing `booked` version this month.
    A row: `campus.name`, `week_text()` of the version's `care_booking_slot` rows, the version's `hours_a_day` and `fee`,
    and `payment`, worked out for the version's live service line (`fee_charge.care_booking_id` = the version,
    kind 'service', no row reverses it):
      * "Paid" when the line's step in `fee_due_steps('infinity', family)` (oldest charge
        first, a year's payments to that year: the rule `care_late_fee` uses, ADR 0174 item 5) has `paid >= amount`;
        the payments are every one recorded, whatever its date (a payment entered ahead of its day counts as paid);
        only the late fee reads them by their dates;
      * else "Checking" when the family has a `pii.payment_claim` with status 'submitted';
      * else "Not paid".
    `today` (default: the school's day): a row carries `late_fee`, what the database's `care_late_fee_due` says a press
    would charge on `today` (never worked out here; it reads payments by their dates, so a payment dated later does
    not stop it), and, when "Not paid", `not_enlisted` once `today` is past the month's 10th and the line is due the day before the month (ADR 0174)."""
    day: date = today or settings.school_today(conn, tenant)
    standing = conn.execute(
        _STANDING + " and b.status = 'booked' order by campus.name, b.child_id", (tenant, first)
    ).fetchall()
    ids = [b["id"] for b in standing]
    # Each read below is one query for the whole month, not one per child: the desk page waits on this call, and on
    # the shared database a few hundred small round trips took longer than the page may wait (10 Dec 2026).
    lines = {
        r["care_booking_id"]: r
        for r in conn.execute(
            "select c.care_booking_id, c.family_id, c.plan_id, c.due_on from fee_charge c"
            " where c.care_booking_id = any(%s) and c.kind = 'service'"
            " and not exists (select 1 from fee_charge x where x.reverses = c.id)",
            (ids,),
        )
    }
    families = sorted({str(r["family_id"]) for r in lines.values()})
    steps: dict[tuple[str, str, date], bool] = {
        (str(r["family_id"]), str(r["plan_id"]), r["due_on"]): r["paid"] >= r["amount"]
        for r in conn.execute(
            "select f.family_id, s.plan_id, s.due_on, s.amount, s.paid"
            " from unnest(%s::uuid[]) as f(family_id), lateral fee_due_steps('infinity', f.family_id) s",
            (families,),
        )
    }  # per family, year and due date: paid in full by the recorded payments
    weeks: dict[object, list[Slot]] = {}
    for x in conn.execute(
        "select booking_id, weekday, starts_at, ends_at from care_booking_slot where booking_id = any(%s)",
        (ids,),
    ):
        weeks.setdefault(x["booking_id"], []).append(
            Slot(weekday=x["weekday"], starts_at=x["starts_at"], ends_at=x["ends_at"])
        )
    lates = {
        r["id"]: r["n"]
        for r in conn.execute(
            "select b.id, care_late_fee_due(%s, b.id, %s) as n from unnest(%s::uuid[]) as b(id)",
            (tenant, day, ids),
        )
    }
    checking = {
        r["family_id"]
        for r in conn.execute(
            "select family_id from pii.payment_claim where tenant_id = %s and status = 'submitted'", (tenant,)
        )
    }
    rows: list[BookingRow] = []
    for b in standing:
        line = lines.get(b["id"])
        # due the day before the month
        whole = line is not None and line["due_on"] == first - timedelta(days=1)
        pay: Payment = (
            "Paid"
            if line and steps.get((str(line["family_id"]), str(line["plan_id"]), line["due_on"]), False)
            else "Checking"
            if b["family_id"] in checking
            else "Not paid"
        )
        rows.append(
            BookingRow(
                child_id=str(b["child_id"]),
                campus=b["campus"],
                week=week_text(weeks.get(b["id"], [])),
                hours_a_day=b["hours_a_day"],
                fee=b["fee"],
                payment=pay,
                booking_id=str(b["id"]),
                late_fee=lates[b["id"]],
                not_enlisted=pay == "Not paid" and whole and day > first + timedelta(days=9),
            )
        )
    before = (first - timedelta(days=1)).replace(day=1)
    now = {r["child_id"] for r in conn.execute(_STANDING + " and b.status = 'booked'", (tenant, first))}
    back = [
        str(r["child_id"])
        for r in conn.execute(_STANDING + " and b.status = 'booked'", (tenant, before))
        if r["child_id"] not in now
    ]
    return Month(month=first.strftime("%Y-%m"), rows=rows, not_rebooked=sorted(back))


def carry(conn: db.Conn, tenant: db.Id, first: date, *, load: bool, by: str) -> tuple[int, int]:
    """No reply means the same hours (ADR 0173 item 4): `care_carry` books, as `by`, each child with a live booking last
    month and no version this month (`first` is the 1st). → (carried, skipped): a child who cannot be booked is
    skipped by the database with a warning, counted here. Not `load`: the same call inside a transaction that is rolled
    back (a dry run, a savepoint when the caller is already in one)."""
    skipped: list[int] = []

    def count(d) -> None:
        if d.severity_nonlocalized == "WARNING":
            skipped.append(1)

    conn.add_notice_handler(count)
    try:
        with conn.transaction(force_rollback=not load):
            n = db.one(conn, "select care_carry(%s, %s, %s) as n", (tenant, first, by))["n"]
    finally:
        conn.remove_notice_handler(count)
    return n, len(skipped)


def month_charges(conn: db.Conn, tenant: db.Id, first: date, *, load: bool, by: str) -> tuple[int, int]:
    """The month's club and transport lines (ADR 0272): `club_charge` and `transport_charge` for every place open in
    the month (`first` is the 1st), as `by`. Each charges a place once a month, so a second run adds nothing.
    → (clubs, transport) lines charged. Not `load`: the same calls in a transaction that is rolled back (a dry run)."""
    with conn.transaction(force_rollback=not load):
        clubs = db.one(conn, "select club_charge(%s, %s, null, %s) as n", (tenant, first, by))["n"]
        buses = db.one(conn, "select transport_charge(%s, %s, null, %s) as n", (tenant, first, by))["n"]
    return clubs, buses


def check_charged(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Every child-month's live daycare charge matches its standing version: for each child and month with a
    `care_booking`, the live service lines (kind 'service', `care_booking_id` any version of that child and month, no
    row reverses them) are exactly one, on the standing version, of its `fee`, when that version is 'booked'; none
    when it is 'cancelled'. → `PASS care-charged: <n> bookings each charged its fee once, <c> cancelled with none` or
    `FAIL care-charged: <k> of <m> child-months charged wrong` (counts only). No booking at the school at all:
    `FAIL care-charged: no daycare booking yet` (an empty database never passes for done)."""
    row = db.one(
        conn,
        "with cm as (select distinct on (child_id, month) id, month, child_id, status, fee from care_booking"
        " where tenant_id = %s order by child_id, month, version desc)"
        " select count(*) as m, count(*) filter (where status = 'booked') as booked,"
        " count(*) filter (where status = 'cancelled') as cancelled,"
        " count(*) filter (where n.live <> case when cm.status = 'booked' then 1 else 0 end"
        "   or (cm.status = 'booked' and n.right_one <> 1)) as wrong"
        " from cm cross join lateral (select count(*) as live, count(*) filter (where l.care_booking_id = cm.id"
        "   and l.amount = cm.fee) as right_one from fee_charge l join care_booking v on v.id = l.care_booking_id"
        "   where v.child_id = cm.child_id and v.month = cm.month and l.kind = 'service'"
        "   and not exists (select 1 from fee_charge x where x.reverses = l.id)) n",
        (tenant,),
    )
    if not row["m"]:
        return False, "FAIL care-charged: no daycare booking yet"
    if row["wrong"]:
        return False, f"FAIL care-charged: {row['wrong']} of {row['m']} child-months charged wrong"
    return True, (
        f"PASS care-charged: {row['booked']} bookings each charged its fee once, {row['cancelled']} cancelled with none"
    )


def check_claims(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Every accepted `pii.payment_claim` has its `fee_payment` of the claim's family, route 'transfer', with the
    claim's reference; no submitted or rejected claim has one. → `PASS claims-paid-once: <a> accepted claims each one
    payment, <r> rejected, <s> waiting` or `FAIL claims-paid-once: <k> claims wrong` (counts only, never a reference). No accepted or rejected claim at the
    school: `FAIL claims-paid-once: no claim decided yet`."""
    row = db.one(
        conn,
        "select count(*) filter (where k.status = 'accepted') as a, count(*) filter (where k.status = 'rejected') as r,"
        " count(*) filter (where k.status = 'submitted') as s,"
        " count(*) filter (where (k.status = 'accepted') <> (p.id is not null)"
        "   or (k.status <> 'accepted' and k.fee_payment_id is not null)) as wrong"
        " from pii.payment_claim k left join fee_payment p on p.id = k.fee_payment_id"
        " and p.family_id = k.family_id and p.route = 'transfer' and p.reference = k.reference and p.reverses is null"
        " where k.tenant_id = %s",
        (tenant,),
    )
    if row["wrong"]:
        return False, f"FAIL claims-paid-once: {row['wrong']} claims wrong"
    if not row["a"] and not row["r"]:
        return False, "FAIL claims-paid-once: no claim decided yet"
    return (
        True,
        f"PASS claims-paid-once: {row['a']} accepted claims each one payment, {row['r']} rejected, {row['s']} waiting",
    )
