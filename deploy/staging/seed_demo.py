"""The demo school on the staging server: made-up families, children, staff and their fees, daycare, clubs and attendance.

Run on a database `bin/testdb fresh` has just built (deploy/staging/reseed.sh does both):
    DATABASE_URL=… STAGING_PASSWORD=… uv run --project packages/engine python deploy/staging/seed_demo.py

Every person here is invented. Emails are @example.test (a domain that can never receive mail, RFC 2606) and every mobile
is 55555 0xxxx: Indian mobile numbers start 6 to 9, so a wa.me link a demo opens should reach no one's WhatsApp.
It goes through the engine's own import commands where one exists
(`family import`, `family tidy`, `fees raise`), so the rows are what those commands make on live. Fixed random seed: a
reseed makes the same school again."""

import csv
import json
import os
import random
import subprocess
import sys
import tempfile
from datetime import date, timedelta
from pathlib import Path

import seed_classes
import seed_story

from engine.core import db, settings
from engine.core.money_claims import submit_claim
from engine.core.staff import NODE_DEFAULT_N, add, give_role, staff_hash

REPO = Path(__file__).resolve().parents[2]
ENGINE = [str(REPO / "bin" / "engine")]
R = random.Random(2026)

FIRST_GIRL = "Aadya Anaya Avni Diya Ira Kiara Meera Myra Navya Pari Riya Saanvi Siya Tara Zoya Ishita Anvi Kavya".split()
FIRST_BOY = "Aarav Advait Arjun Ayaan Dhruv Ishaan Kabir Krish Reyansh Rohan Shaurya Vihaan Vivaan Yash Neel Om Rudra Atharv".split()
LAST = "Agarwal Bhosale Deshpande Gokhale Iyer Joshi Kulkarni Mehta Nair Patil Rao Sathe Shah Shinde Thakur Varma Kapoor Pawar".split()
ADULT_F = "Aditi Gauri Kavita Madhuri Neha Pooja Rashmi Sneha Swati Vaishali".split()
ADULT_M = "Amit Anand Kunal Mahesh Nikhil Rahul Sachin Sameer Sandeep Vikram".split()

# (programme words as the children file writes them, children) — every grade the school teaches, a few on daycare.
# Live's size (144 children, 21 Dec 2026), so a page shows as many rows as the school's does: 38 children hid tables that
# only break at live's length (the PR walk, ADR 0275).
GRADES = [
    ("Playgroup", 10), ("Nursery (Gurukul)", 14), ("K1 (Gurukul)", 16), ("K2", 18),
    ("Grade 1", 20), ("Grade 2", 20), ("Grade 3", 18), ("Grade 4", 16), ("Grade 5", 12),
]
# The first families take the longest names a real Pune roll holds, so a cell meets them on every page: a long parent
# name ran over the next cell on live Families (21 Dec 2026, PR 1765) and 38 short demo names never showed it.
# (last name, mother, father, children's first names) — one family of four, one with one parent only (father blank).
LONG_FAMILIES = [
    ("Venkatasubramanian", "Bhagyalakshmi", "Venkataramanan", ["Sai Shreenidhi", "Lakshminarayanan"]),
    ("Deshpande-Kulkarni", "Shubhangi Madhavi", "Chandrashekhar", ["Aadhya Sai Lakshmi"]),
    ("Raghunathan Iyengar", "Padmavathi", "", ["Hiranmayee"]),
    ("Bandyopadhyay", "Rajyalakshmi", "Satyanarayana", ["Vishwaroop", "Yajnavalkya", "Jayalakshmi", "Ananthapadmanabhan"]),
]
GRADE_AGE = {"Playgroup": 2, "Nursery (Gurukul)": 3, "K1 (Gurukul)": 4, "K2": 5, "Grade 1": 6, "Grade 2": 7,
             "Grade 3": 8, "Grade 4": 9, "Grade 5": 10}
HEAD = ["", "Demo school children list", "", ""]
COLS = ["Child First Name", "Child Last Name", "Birthday", "Programs", "Date of Joining"] + [
    f"{p} {f}" for p in ("Parent1", "Parent2", "Guardian") for f in ("First Name", "Last Name", "Email", "Mobile", "Relation")
]

phone_n = iter(range(1, 10000))


def phone() -> str:
    return f"55555{next(phone_n):05d}"


def engine(*args: str) -> None:
    print("$ engine", " ".join(args), flush=True)
    subprocess.run([*ENGINE, *args], check=True)


def years(conn: db.Conn, t) -> None:
    """This school year and next, as live has them (2027-28's fee plan is seeded with the school)."""
    for label, start, end in (("2026-27", "2026-06-01", "2027-05-31"), ("2027-28", "2027-06-01", "2028-05-31")):
        conn.execute(
            "insert into academic_year (tenant_id, label, starts_on, ends_on) values (%s, %s, %s, %s)"
            " on conflict do nothing",
            (t, label, start, end),
        )
    # 2026-27's balances are copied from the office's sheet: the plan migration 20270301110000 makes for a school that
    # existed then, and a school made later (as this one, by `engine load`) has not got
    conn.execute(
        "insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent,"
        " benefit_cap, late_fee_per_day, referral_amount, switching_months, match_days, rules)"
        " values (%s, '2026-27', '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied') on conflict do nothing",
        (t,),
    )


def children_file(path: Path) -> int:
    """The children file in the export's own shape: families of one to three children, two parents each, after the
    long-named families (LONG_FAMILIES) first."""
    kids = [(word, i) for word, n in GRADES for i in range(n)]
    R.shuffle(kids)
    today = date.today()
    rows, k, fam = [], 0, -1
    while k < len(kids):
        fam += 1
        long = LONG_FAMILIES[fam] if fam < len(LONG_FAMILIES) else None
        size = len(long[3]) if long else R.choice([1] * 9 + [2, 2, 3])  # most families one child, as live (144 children, 132 families)
        last = long[0] if long else R.choice(LAST)
        mum, dad = (long[1], long[2]) if long else (R.choice(ADULT_F), R.choice(ADULT_M))
        mum_ph, dad_ph = phone(), phone()  # one family: the same parents, by the same numbers, on every child's row
        handle = last.lower().replace(" ", "").replace("-", "")
        for j, (word, _) in enumerate(kids[k : k + size]):
            girl = R.random() < 0.5
            first = long[3][j] if long else R.choice(FIRST_GIRL if girl else FIRST_BOY)
            born = date(today.year - GRADE_AGE[word] - 1, R.randint(1, 12), R.randint(1, 28))
            joined = date(R.choice([2023, 2024, 2025, 2026]), 6, 15)
            prog = word + (", Daycare Gurukul" if R.random() < 0.2 and word != "Playgroup" else "")
            father = (
                [dad, last, f"{dad.lower()}.{handle}{fam}@example.test", dad_ph, "Father"] if dad else ["", "", "", "", ""]
            )
            rows.append([
                first, last, born.strftime("%d-%b-%Y"), prog, joined.strftime("%d-%b-%Y"),
                mum, last, f"{mum.lower().replace(' ', '.')}.{handle}{fam}@example.test", mum_ph, "Mother",
                *father,
                "", "", "", "", "",
            ])
        k += size
    # one family with names as long as live's (21 Dec: long real names ran over their table cells on live, never on staging's
    # short made-up ones), so the layout check on staging finds that before live does. Appended last: the random families stay as they were.
    long_last = "Ramachandran-Fitzwilliams"
    for first, word in (("Saraswathiamma Devika", "Grade 2"), ("Aaravindakshan Omkar", "K1 (Gurukul)")):
        born = date(today.year - GRADE_AGE[word] - 1, 3, 4)
        rows.append([
            first, long_last, born.strftime("%d-%b-%Y"), word + ", Daycare Gurukul", date(2025, 6, 15).strftime("%d-%b-%Y"),
            "Bhagyashree Lakshminarayan", long_last, "bhagyashree.long@example.test", "5555509991", "Mother",
            "Jaswinderpal Kohli", f"{long_last} (parent)", "jaswinderpal.long@example.test", "5555509992", "Father",
            "", "", "", "", "",
        ])
    # the family the story is told on (seed_story.py): a child in Grade 2 and her brother in K2, after the random ones too
    families = [(seed_story.FAMILY, 9981), *((f, 9971 - 2 * i) for i, f in enumerate(seed_classes.FAMILIES))]
    for (last, mum, dad, children), n in families:
        for first, word in children:
            born = date(today.year - GRADE_AGE[word.split(",")[0]] - 1, 7, 12)
            rows.append([
                first, last, born.strftime("%d-%b-%Y"), word, date(2025, 6, 15).strftime("%d-%b-%Y"),
                mum, last, f"{mum.lower()}.{last.lower()}@example.test", f"555550{n}", "Mother",
                dad, last, f"{dad.lower()}.{last.lower()}@example.test", f"555550{n + 1}", "Father",
                "", "", "", "", "",
            ])
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        for line in HEAD:
            w.writerow([line])
        w.writerow(COLS)
        w.writerows(rows)
    return len(rows)


STAFF = [  # name, sign-in, role on the list, a role granted beside it, classes (as child_now.section names them), campus
    ("Demo Founder", "demo.founder", "coordinator", "owner", [], "Gurukul"),
    # the grant makes her a desk reader (desk_reader): every class's parent questions
    ("Meenal Apte", "demo.coordinator", "coordinator", "coordinator", [], "Gurukul"),
    ("Suresh Pawar", "demo.office", "educator", "office", [], "Gurukul"),
    ("Asha Rane", "asha.educator", "educator", None, ["G1 Gurukul"], "Gurukul"),
    ("Bina Kulkarni", "bina.educator", "educator", None, ["G2 Gurukul"], "Gurukul"),
    ("Chitra Menon", "chitra.educator", "educator", None, ["G3 Gurukul"], "Gurukul"),
    ("Deepa Joshi", "deepa.educator", "educator", None, ["G4 Gurukul", "G5 Gurukul"], "Gurukul"),
    ("Esha Naik", "esha.educator", "educator", None, ["K2 Gurukul"], "Gurukul"),
    ("Farah Shaikh", "farah.educator", "educator", None, ["K1 Gurukul", "N Gurukul"], "Neev"),
    # names as long as the school's real ones, for the staff lists, timetables and "who wrote it" cells
    ("Venkatalakshmi Ramachandran", "venkatalakshmi.ramachandran", "educator", None, [], "Gurukul"),  # no class: G1 has its class educator
    ("Shubhangi Deshpande-Kulkarni", "shubhangi.deshpande-kulkarni", "coordinator", None, [], "Neev"),
]


def people(conn: db.Conn, password: str) -> None:
    n = int(settings.threshold(conn, "password.scrypt_n", NODE_DEFAULT_N))
    founder = "demo.founder@example.test"
    for name, sign_in, role, grant, classes, campus in STAFF:
        email = f"{sign_in}@example.test"
        if conn.execute("select 1 from pii.staff where email = %s", (email,)).fetchone():
            continue
        add(conn, email, name, role, staff_hash(password, os.urandom(16).hex(), n), classes, campus)
        if grant:
            give_role(conn, email, grant, founder)
    print(f"staff: {len(STAFF)} (sign in as demo.founder@example.test)")


GRADE_PROGRAM = {"PG": "Playgroup", "N": "Nursery (Gurukul)", "K1": "K1 (Gurukul)", "K2": "K2", "G1": "Grade 1",
                 "G2": "Grade 2", "G3": "Grade 3", "G4": "Grade 4", "G5": "Grade 5"}


def payments(conn: db.Conn, t) -> None:
    """Half the families paid the seat advance by transfer, a few paid everything, the rest nothing yet."""
    fams = conn.execute(
        "select family_id, sum(amount) as owed from fee_charge where tenant_id = %s group by family_id order by family_id",
        (t,),
    ).fetchall()
    n = 0
    for i, f in enumerate(fams):
        share = (1.0, 0.0, 0.3, 0.0)[i % 4]
        if share:
            conn.execute(
                "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, recorded_by)"
                " values (%s, %s, %s, %s, 'transfer', %s, 'staging demo seed')",
                (t, f["family_id"], round(float(f["owed"]) * share), date.today() - timedelta(days=R.randint(3, 40)),
                 f"DEMO{R.randint(10**9, 10**10 - 1)}"),
            )
            n += 1
    print(f"payments: {n} of {len(fams)} families")


def one_campus(conn: db.Conn, t) -> None:
    """Daycare and clubs at Neev from January 2027, as the school's own (ADR 0280)."""
    conn.execute(
        "insert into config (tenant_id, key, value, description)"
        " select %s, 'care.campus', jsonb_build_object('campus_id', id, 'from', '2027-01-01'),"
        " 'The one campus daycare and clubs run at (ADR 0280)'"
        " from campus where tenant_id = %s and name = 'Neev' on conflict (tenant_id, key) do nothing",
        (t, t),
    )


def daycare(conn: db.Conn, t) -> None:
    """This month's daycare for six children of K1 to G2, through `care_book`; next month waits for each parent (ADR 0284)."""
    this = date.today().replace(day=1)
    kids = conn.execute(
        "select c.id as child_id, k.campus_id from child_now c join school_class k on k.id = c.class_id"
        " where c.active and k.grade_code in ('K1', 'K2', 'G1', 'G2') order by c.id limit 6"
    ).fetchall()
    for i, k in enumerate(kids):
        ends = ("17:30", "16:00", "18:00")[i % 3]
        slots = [{"weekday": d, "starts_at": "13:30", "ends_at": ends} for d in range(1, 6)]
        conn.execute(
            "select care_book(%s, %s, %s, %s, %s::jsonb, 'demo.office@example.test', true)",
            (t, k["child_id"], k["campus_id"], this, json.dumps(slots)),
        )
    print(f"daycare: {len(kids)} children booked for {this:%b %Y}")


def transport(conn: db.Conn, t) -> None:
    """One bus route and four children of G3 to G5 on it, charged for this month, so Fees has families who owe for transport (ADR 0296)."""
    this = date.today().replace(day=1)
    route = db.one(
        conn,
        "insert into transport_route (tenant_id, name, stops, monthly_fee, recorded_by)"
        " values (%s, 'East route', 'Lake gate, Market corner, Hill road', 3500, 'demo.office@example.test') returning id",
        (t,),
    )["id"]
    kids = conn.execute(
        "select c.id as child_id from child_now c join school_class k on k.id = c.class_id"
        " where c.active and k.grade_code in ('G3', 'G4', 'G5') order by c.id limit 4"
    ).fetchall()
    for i, k in enumerate(kids):
        stop = ("Lake gate", "Market corner", "Hill road")[i % 3]
        conn.execute(
            "select transport_place_set(%s, %s, %s, %s, true, %s, 'demo.office@example.test')",
            (t, k["child_id"], route, this, stop),
        )
    conn.execute("select transport_charge(%s, %s, null, 'demo.office@example.test')", (t, this))
    print(f"transport: {len(kids)} children on one route for {this:%b %Y}")


# (name, youngest age in months, rupees a month, places or None, [(weekday, starts, ends)]) — made up, for the parent's
# Clubs page; no child holds a place, so a walkthrough joins one
CLUBS = [
    ("Art club", 48, 2500, 12, [(2, "14:30", "15:30"), (4, "14:30", "15:30")]),
    ("Chess club", 72, 2000, 10, [(3, "14:30", "15:30")]),
    ("Football club", 60, 3000, None, [(1, "15:00", "16:00"), (5, "15:00", "16:00")]),
]


def clubs(conn: db.Conn, t) -> None:
    """Three after-school clubs at Neev, where the school runs them (ADR 0280), so a parent has something to join."""
    campus = db.one(
        conn,
        "select id from campus where tenant_id = %s and name = 'Neev'",
        (t,),
    )["id"]
    for name, age, fee, cap, sessions in CLUBS:
        club = db.one(
            conn,
            "insert into club (tenant_id, campus_id, name, min_age_months, monthly_fee, capacity)"
            " values (%s, %s, %s, %s, %s, %s) returning id",
            (t, campus, name, age, fee, cap),
        )["id"]
        conn.cursor().executemany(
            "insert into club_session (club_id, tenant_id, weekday, starts_at, ends_at) values (%s, %s, %s, %s, %s)",
            [(club, t, d, a, b) for d, a, b in sessions],
        )
    print(f"clubs: {len(CLUBS)}")

def attendance(conn: db.Conn, t) -> None:
    """The last 15 school days (Monday to Friday): most present, a few absent or on leave, as the gate file reads."""
    kids = conn.execute(
        "select c.id as child_id, k.grade_code from child_now c join school_class k on k.id = c.class_id where c.active"
    ).fetchall()
    day, days = date.today(), []
    while len(days) < 15:
        day -= timedelta(days=1)
        if day.weekday() < 5:
            days.append(day)
    rows = []
    for k in kids:
        for d in days:
            roll = R.random()
            status = "present" if roll < 0.9 else "absent" if roll < 0.97 else "leave"
            in_t = f"08:{R.randint(10, 35):02d}" if status == "present" else None
            rows.append((t, k["child_id"], d, GRADE_PROGRAM[k["grade_code"]], status, in_t, "gate" if in_t else None))
    conn.cursor().executemany(
        "insert into attendance (tenant_id, child_id, on_date, program, status, in_time, how)"
        " values (%s, %s, %s, %s, %s, %s, %s) on conflict do nothing",
        rows,
    )
    print(f"attendance: {len(rows)} marks over {len(days)} school days")


def claims(conn: db.Conn) -> None:
    """Two things staff bought for the school, their claims waiting for a yes: approving one is an everyday job (docs/ux/nav), so one always waits."""
    today = settings.school_today(conn)
    for who, amount, vendor, category, campus, ago in (
        ("asha.educator", 640, "Sharma Stationers", "Printing & copying", "Gurukul", 4),
        ("farah.educator", 1250, "Green Leaf Nursery", "Housekeeping & hygiene", "Gurukul", 2),
    ):
        by = db.one(conn, "select staff_id from pii.staff where email = %s", (f"{who}@example.test",))["staff_id"]
        submit_claim(conn, by, amount, today - timedelta(days=ago), vendor, category, campus)
    print("claims: 2 waiting for approval")


def main() -> None:
    password = os.environ.get("STAGING_PASSWORD", "")
    if len(password) < 10:
        sys.exit("STAGING_PASSWORD (10+ characters) is the demo staff's password; it is not set")
    url = os.environ["DATABASE_URL"]
    if "supabase" in url:
        sys.exit("this seeds the staging database only; DATABASE_URL names a Supabase database")
    with db.connect() as conn:
        t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        years(conn, t)
        conn.commit()
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "children.csv"
        print(f"children file: {children_file(f)} children")
        engine("family", "import", str(f), "--by", "staging demo seed")
    engine("family", "tidy", "--apply", "--by", "staging demo seed")
    with db.connect() as conn:
        people(conn, password)
        conn.commit()
    engine("fees", "raise", "2027-28", "--by", "staging demo seed")
    with db.connect() as conn:
        # the screens the school has switched on for its educators, on here too, so the demo shows every page
        conn.execute(
            "update config set value = 'true'::jsonb where key in"
            " ('educator.timetable_enabled', 'voice.screens_enabled', 'voice.recording_enabled')"
        )
        payments(conn, t)
        one_campus(conn, t)
        daycare(conn, t)
        clubs(conn, t)
        transport(conn, t)
        attendance(conn, t)
        claims(conn)
        conn.commit()
        seed_story.tell(conn, t)


if __name__ == "__main__":
    main()
