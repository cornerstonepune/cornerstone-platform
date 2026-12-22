"""A term in the made-up school's life, for the staging site: a timetable with activities and materials, Sports Day planned from last
year's, chats that turn into tasks, parents' tickets with one that went up a step, a class's marked papers, notes on a child, 1:1s.

`seed_demo.py` calls `tell()` last, on the school it has just made. Every name and word here is invented. Days are counted from the day
it runs, so a reseed tells the same story again, fresh. Where the site has a door (a database function that checks who is asking) the row
is made through it, as the person who would make it; the days are then put back in time, with the append-only rules off for this
transaction, which only the staging database's owner can do."""

import datetime as dt
import json
import random
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any
from zoneinfo import ZoneInfo

import seed_classes
import seed_trial
from psycopg.types.json import Jsonb

from engine.core import db, stock
from engine.desk import tickets
from engine.fees import receipts
from engine.w2_print import materials_list
from engine.w4_close import assessment_note

HERE = ZoneInfo("Asia/Kolkata")
R = random.Random(8)
NOW = dt.datetime.now(HERE)
TODAY = NOW.date()
while TODAY.weekday() > 4:  # a school day: a weekend's reseed tells Monday
    TODAY += dt.timedelta(days=1)

# One made-up family the parent's page, the child's reports and the tickets are shown on.
FAMILY = ("Sathaye", "Rhea", "Nikhil", [("Meher", "Grade 2"), ("Kian", "K2, Daycare Gurukul")])

BINA, MEENAL, ASHA, CHITRA, DEEPA, ESHA, FARAH, SURESH, FOUNDER = (
    "bina.educator", "demo.coordinator", "asha.educator", "chitra.educator", "deepa.educator", "esha.educator",
    "farah.educator", "demo.office", "demo.founder")  # fmt: skip


def ago(minutes: float = 0, days: float = 0) -> dt.datetime:
    return NOW - dt.timedelta(minutes=minutes, days=days)


def spoke(minutes: float) -> dt.datetime:
    """A line said this many minutes ago; before the school day has begun, that long before yesterday's end instead."""
    t = ago(minutes)
    return t if t.time() >= dt.time(8) else min(dt.datetime.combine(school_day(-1), dt.time(17, 30), HERE), ago(3)) - dt.timedelta(minutes=minutes)


def school_day(n: int) -> dt.date:
    """The nth school day (Monday to Friday) from today; negative is before."""
    d, step = TODAY, 1 if n > 0 else -1
    while n:
        d += dt.timedelta(days=step)
        if d.weekday() < 5:
            n -= step
    return d


def at(n: int, clock: str) -> dt.datetime:
    """A moment on the nth school day from today, never later than a few minutes ago."""
    h, m = map(int, clock.split(":"))
    return min(dt.datetime.combine(school_day(n), dt.time(h, m), HERE), ago(3))


class Story:
    def __init__(self, conn: db.Conn, tenant: Any) -> None:
        self.c, self.t = conn, tenant
        self.who = {
            r["email"].split("@")[0]: r["staff_id"]
            for r in conn.execute("select email, staff_id from pii.staff where tenant_id = %s", (tenant,)).fetchall()
        }
        self.klass = {
            r["label"]: r
            for r in conn.execute("select id, label, grade_code, campus_id from school_class where tenant_id = %s", (tenant,)).fetchall()
        }
        self.kids = {
            label: conn.execute(
                "select c.id, c.roll_no, p.first_name, p.last_name, f.family_id from child_now c join pii.child p on p.child_id = c.id"
                " join family_child f on f.child_id = c.id where c.class_id = %s and c.active order by c.roll_no::int",
                (k["id"],),
            ).fetchall()
            for label, k in self.klass.items()
        }

    def one(self, q: str, *a: Any) -> Any:
        row = self.c.execute(q, a).fetchone()
        return next(iter(row.values())) if row else None

    def run(self, q: str, *a: Any) -> None:
        self.c.execute(q, a)

    def as_(self, person: str) -> "Story":
        """What follows is done as this person, through the site's own doors."""
        self.run("select set_config('app.staff_id', %s, true)", str(self.who[person]))
        return self

    def child(self, first: str, last: str = FAMILY[0]) -> Any:
        return self.one("select child_id from pii.child where first_name = %s and last_name = %s", first, last)

    def kid(self, label: str, first: str) -> Any:
        """The child of this class with this first name, or its first child when nobody has it."""
        kids = self.kids[label]
        return next((k for k in kids if k["first_name"] == first and len(k["last_name"]) < 11), kids[0])["id"]

    @contextmanager
    def past(self) -> Iterator[None]:
        """Rows of these lines are given a day in the past: the append-only rules are off for them."""
        self.run("set local session_replication_role = replica")
        yield
        self.run("set local session_replication_role = origin")

    def back(self, table: str, row: Any, when: dt.datetime, *cols: str) -> None:
        """This row as if made at `when`."""
        sets = ", ".join(f"{c} = %s" for c in ("created_at", *cols))
        with self.past():
            self.run(f"update {table} set {sets} where id = %s", *([when] * (1 + len(cols))), row)


# ---------------------------------------------------------------------------------------------------- the day: lessons and materials

PRIMARY = [("08:30", "08:45", "Circle time", True), ("08:45", "09:30", "Period 1", False), ("09:30", "10:15", "Period 2", False),
           ("10:15", "10:35", "Snack and play", True), ("10:35", "11:20", "Period 3", False), ("11:20", "12:05", "Period 4", False),
           ("12:05", "12:45", "Lunch", True), ("12:45", "13:30", "Period 5", False), ("13:30", "14:15", "Period 6", False),
           ("14:15", "14:30", "Pack up and home", True)]  # fmt: skip
EARLY = [("09:00", "09:20", "Circle time", True), ("09:20", "10:00", "Period 1", False), ("10:00", "10:40", "Period 2", False),
         ("10:40", "11:00", "Snack and play", True), ("11:00", "11:40", "Period 3", False), ("11:40", "12:20", "Period 4", False),
         ("12:20", "13:00", "Outdoor play and home", True)]  # fmt: skip
PLAY = [("10:00", "10:20", "Circle time", True), ("10:20", "11:00", "Period 1", False), ("11:00", "11:15", "Snack", True),
        ("11:15", "11:45", "Period 2", False), ("11:45", "12:00", "Songs and home", True)]  # fmt: skip
# the subject of each lesson of the day, Monday to Friday
PRIMARY_WEEK = [["NUM", "ENG", "SCI", "HIN", "ART", "PE"], ["NUM", "ENG", "HIN", "SCI", "PE", "GP"], ["ENG", "NUM", "GP", "HIN", "MUS", "COM"],
                ["NUM", "ENG", "SCI", "MAR", "PE", "ART"], ["ENG", "NUM", "HIN", "GP", "MUS", "PE"]]  # fmt: skip
EARLY_WEEK = [["math", "phonics", "story", "art"], ["english", "math", "rhymes_dance", "pe"], ["math", "phonics", "general_awareness", "clay"],
              ["english", "math", "story", "music"], ["math", "phonics", "practical_life", "pe"]]  # fmt: skip
PLAY_WEEK = [["story", "art"], ["rhymes", "clay"], ["story", "pe"], ["rhymes", "art"], ["music", "pe"]]
TOPICS = {
    "NUM": ["Two-digit take away with exchange", "Number lines to 100", "Stories with add and take away", "Measuring with a ruler", "Patterns in the hundred square"],
    "ENG": ["Describing words", "Reading aloud: The Kite", "Writing three sentences", "Listening and retelling", "Joining words: and, but"],
    "SCI": ["What plants need", "Push and pull", "Floating and sinking", "Our teeth"], "HIN": ["मात्रा: ई की", "कविता पाठ", "शब्द और चित्र"],
    "MAR": ["ओळख आणि संवाद", "बडबडगीत"], "GP": ["Our neighbourhood", "Who keeps us safe", "Water at home"], "COM": ["Giving clear steps", "Drawing with shapes"],
    "ART": ["Leaf printing", "House flags for Sports Day", "Warli figures"], "MUS": ["Clap the beat", "Sports Day song"], "PE": ["Relay practice: passing the baton", "Balance and hop", "Sack race practice"],
}  # fmt: skip
HEADS = {"math": ("Maths", "Block Room"), "english": ("English",), "phonics": ("English",), "story": ("Story Telling",), "rhymes": ("Rhymes & Songs", "Rhymes"),
         "rhymes_dance": ("Rhymes & Songs", "Rhymes", "Dance"), "music": ("Music", "Rhymes"), "art": ("Arts & Crafts", "Art & Craft"), "clay": ("Clay",),
         "pe": ("GMS",), "general_awareness": ("Science & Geo", "BOB", "Sci & Geo"), "practical_life": ("PLS",)}  # fmt: skip

# (code, name, unit, category, in the store now, minimum)
ITEMS = [
    ("ICE-CREAM-STICKS", "Ice cream sticks", "pieces", 420, 300), ("RUBBER-BANDS", "Rubber bands", "pieces", 60, 100),
    ("NUMBER-CARDS", "Number cards 1 to 100", "sets", 12, 6), ("PLACE-VALUE-MATS", "Place value mats", "pieces", 24, 20),
    ("CHART-PAPER", "Chart paper", "sheets", 18, 25), ("GLUE-STICKS", "Glue sticks", "pieces", 0, 20),
    ("CRAYONS", "Crayon boxes", "boxes", 34, 20), ("SAFETY-SCISSORS", "Safety scissors", "pieces", 26, 20),
    ("POSTER-COLOURS", "Poster colours", "bottles", 9, 12), ("PAINT-BRUSHES", "Paint brushes", "pieces", 40, 24),
    ("BEAN-SEEDS", "Bean seeds", "packets", 6, 4), ("COTTON-WOOL", "Cotton wool", "rolls", 5, 3), ("CLEAR-CUPS", "Clear plastic cups", "pieces", 75, 40),
    ("STORY-CARDS", "Story picture cards", "sets", 8, 4), ("RELAY-BATONS", "Relay batons", "pieces", 6, 8),
    ("CONES", "Marking cones", "pieces", 30, 24), ("CLOTH-FLAGS", "Plain cloth flags", "pieces", 15, 20), ("FABRIC-MARKERS", "Fabric markers", "sets", 4, 4),
    ("TEN-FRAMES", "Ten frames", "pieces", 30, 20), ("COUNTERS", "Counters", "pieces", 900, 500), ("BASE-TEN-BLOCKS", "Base ten blocks", "sets", 6, 5),
    ("RULERS-30CM", "Rulers, 30 cm", "pieces", 48, 40), ("A4-PAPER", "A4 paper", "sheets", 1500, 1000), ("SACKS", "Jute sacks", "pieces", 10, 12),
]  # fmt: skip
CATEGORY = {"A4-PAPER": "Stationery & art supplies", "CHART-PAPER": "Stationery & art supplies", "GLUE-STICKS": "Stationery & art supplies",
            "CRAYONS": "Stationery & art supplies", "POSTER-COLOURS": "Stationery & art supplies", "PAINT-BRUSHES": "Stationery & art supplies",
            "SACKS": "Events & celebrations", "RELAY-BATONS": "Events & celebrations", "CLOTH-FLAGS": "Events & celebrations"}  # fmt: skip

# Grade 2's activities: the first of a subject is today's. (code, subject, strand, name, objective, steps, levels 0-3, materials)
ACTIVITIES = [
    ("NUM-1", "NUM", "Maths", "Bundles of ten: take away with exchange", "Children take a two-digit number away from another by opening a bundle of ten when the ones are not enough.",
     ["Each pair makes 42 with sticks: 4 bundles and 2 loose.", "Ask for 17 away. Let them find out that 2 loose sticks are not enough.", "Open one bundle together. Say the words: we exchange one ten for ten ones.",
      "Take away 7 ones, then 1 ten. Count what is left.", "Pairs do 53 - 28 and 61 - 35 on the mat, then draw what they did."],
     ["Counts every stick again from one", "Opens a bundle when shown", "Opens a bundle alone and gets the answer", "Explains why a ten had to be opened, and tries a new sum"],
     [("ICE-CREAM-STICKS", 220), ("RUBBER-BANDS", 44), ("PLACE-VALUE-MATS", 11)]),
    ("NUM-2", "NUM", "Maths", "Jump along the number line", "Children add and take away on an empty number line using jumps of ten and one.",
     ["Draw one long empty line on the floor.", "A child walks 36 + 23: two jumps of ten, three of one.", "Pairs draw the same jumps in their books.", "Swap: one says the sum, the other draws the jumps."],
     ["Jumps in ones only", "Jumps in tens with help", "Jumps in tens and ones alone", "Finds a shorter way and says why"], [("CHART-PAPER", 6), ("NUMBER-CARDS", 4)]),
    ("NUM-3", "NUM", "Maths", "The class shop", "Children solve one-step stories with add and take away using a price list.",
     ["Set up four shops with a price list each.", "Every child has 50 rupees in paper notes.", "Buy two things. Write the sum and what is left.", "Shopkeepers check the sum before giving the thing."],
     ["Picks things but cannot total", "Totals two prices with sticks", "Totals and finds what is left", "Makes a story sum for a friend"], [("A4-PAPER", 22), ("NUMBER-CARDS", 4)]),
    ("ENG-1", "ENG", "English", "The feely bag: describing words", "Children describe an object they can feel but not see.",
     ["Hide six things in a cloth bag.", "One child feels and says three describing words. The others guess.", "Write the words on the word wall.", "Each child writes two sentences about their favourite thing."],
     ["Names the thing only", "Uses one describing word", "Uses three describing words", "Joins two describing words in a sentence"], [("STORY-CARDS", 2), ("A4-PAPER", 22)]),
    ("ENG-2", "ENG", "English", "Reading aloud: The Kite", "Children read a short passage aloud with expression.", ["Read the page once to the class.", "Partners read a line each.", "Ask: how did Avni feel when the string broke?", "Two pairs perform."],
     ["Reads single words", "Reads a line with help", "Reads the page smoothly", "Reads with feeling and answers why"], [("STORY-CARDS", 4)]),
    ("SCI-1", "SCI", "Science", "Grow a bean: what plants need", "Children set up a fair test: light, water, both or neither.",
     ["Four cups in each group: light and water, only light, only water, neither.", "Wet the cotton, place two beans, label the cup.", "Each child draws what they think will happen.", "Pick the group's watering leader for the week."],
     ["Plants a bean", "Says plants need water", "Says what each cup is testing", "Predicts and gives a reason"], [("BEAN-SEEDS", 2), ("COTTON-WOOL", 1), ("CLEAR-CUPS", 24)]),
    ("SCI-2", "SCI", "Science", "Push, pull, stop", "Children find pushes and pulls around the school.", ["Walk the corridor with a tally sheet.", "Mark each push and pull.", "Sort them on the chart."],
     ["Points to a push", "Tells push from pull", "Sorts six examples", "Finds one that is both"], [("CHART-PAPER", 4), ("A4-PAPER", 22)]),
    ("HIN-1", "HIN", "Hindi", "ई की मात्रा का खेल", "बच्चे ई की मात्रा वाले शब्द पढ़ते और बनाते हैं।", ["शब्द कार्ड बाँटिए।", "मात्रा वाले शब्द ज़ोर से पढ़िए।", "जोड़ी में दो नए शब्द बनाइए।"],
     ["अक्षर पहचानता है", "मदद से पढ़ता है", "अकेले पढ़ता है", "नए शब्द बनाता है"], [("STORY-CARDS", 3)]),
    ("GP-1", "GP", "Global perspectives", "Map our lane", "Children draw the lane outside school and mark who works there.", ["Walk to the gate and back.", "List the people we saw at work.", "Draw the lane as a group and mark each one."],
     ["Draws one place", "Marks two people", "Draws the lane in order", "Explains how the people help each other"], [("CHART-PAPER", 5), ("CRAYONS", 5)]),
    ("ART-1", "ART", "Visual Arts", "House flags for Sports Day", "Children design one flag for their house with a sign that means something to them.",
     ["Each house talks for five minutes: what are we good at together?", "Sketch on paper first.", "Draw on cloth with fabric markers.", "Hang the flags to dry with the house name on the back."],
     ["Colours a shape", "Draws a sign", "Draws a sign and says what it means", "Works with others to agree one design"], [("CLOTH-FLAGS", 4), ("FABRIC-MARKERS", 2), ("A4-PAPER", 22)]),
    ("PE-1", "PE", "Physical education", "Relay practice: passing the baton", "Children pass a baton while moving, inside the box, without dropping it.",
     ["Warm up: two rounds of the field.", "Stand in fours. Pass the baton down the line, eyes forward.", "Walk the pass, then jog it.", "Two teams race. The rest cheer and count drops."],
     ["Stops to pass", "Passes while walking", "Passes while jogging", "Calls the pass and helps the team"], [("RELAY-BATONS", 6), ("CONES", 16)]),
    ("MUS-1", "MUS", "Music", "Clap the beat", "Children keep a steady beat in a group.", ["Clap the beat of the Sports Day song.", "Half clap, half sing.", "Swap."], ["Claps along", "Keeps the beat for a line", "Keeps the beat alone", "Leads the group"], []),
    ("COM-1", "COM", "Primary Computing", "Be the robot", "Children give clear steps in order.", ["One child is the robot.", "The others write steps to reach the door.", "Find the step that went wrong and fix it."],
     ["Gives one step", "Gives steps in order", "Finds a wrong step", "Uses a repeat"], [("CONES", 8)]),
    ("MAR-1", "MAR", "Marathi", "ओळख आणि संवाद", "मुले स्वतःची ओळख करून देतात.", ["वर्तुळात बसा.", "नाव आणि आवड सांगा.", "मित्राची ओळख करून द्या."], ["नाव सांगतो", "एक वाक्य", "तीन वाक्ये", "मित्राची ओळख करून देतो"], []),
]  # fmt: skip

CLASS_ACTIVITIES = {"G1": seed_classes.GRADE_1, "G2": ACTIVITIES, "G3": seed_classes.GRADE_3}


def day_and_materials(s: Story) -> None:
    c, t = s.c, s.t
    c.cursor().executemany(
        "insert into material_item (tenant_id, code, name, unit, home, category) values (%s, %s, %s, %s, 'school', %s) on conflict do nothing",
        [(t, code, name, unit, CATEGORY.get(code, "Teaching & activity materials (TLM)")) for code, name, unit, _, _ in ITEMS],
    )
    mine: dict[tuple[str, str], list[str]] = {}
    for band, (short, subject, strand, name, objective, steps, levels, uses) in [(b, a) for b, acts in CLASS_ACTIVITIES.items() for a in acts]:
        code = f"DEMO-{band}-{short}"
        mine.setdefault((band, subject), []).append(code)
        idea, slips = seed_classes.WATCH.get(f"{band}-{short}", ("", []))
        watch = Jsonb({"idea": idea, "slips": [{"keyword": k, "spot": x} for k, x in slips]}) if idea else None
        s.run(
            "insert into activity (tenant_id, code, band, strand, name, objective, level_0, level_1, level_2, level_3, steps, steps_list, materials, subject_code, thinking, thinking_doc)"
            " values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) on conflict do nothing",
            t, code, band, strand, name, objective, *levels, "\n".join(f"{i}. {x}" for i, x in enumerate(steps, 1)), Jsonb(steps),
            ", ".join(next(n for k, n, *_ in ITEMS if k == u) for u, _ in uses), subject, idea, watch,
        )  # fmt: skip
        for i, (item, n) in enumerate(uses, 1):
            s.run(
                "insert into activity_material (tenant_id, activity_code, material_code, quantity, ord, source) values (%s, %s, %s, %s, %s, 'person')",
                t, code, item, n, i,
            )  # fmt: skip
    band_acts: dict[tuple[str, str], list[tuple[str, str]]] = {}
    for g in ("K1", "K2"):
        for head, groups in HEADS.items():
            band_acts[(g, head)] = [
                (r["code"], r["name"])
                for r in c.execute("select code, name from activity where band = %s and strand = any(%s) and length(name) between 6 and 44 order by code limit 12", (g, list(groups))).fetchall()
            ]
    monday = TODAY - dt.timedelta(days=TODAY.weekday())
    days = [d for d in (monday + dt.timedelta(days=i) for i in range(-28, 28)) if d.weekday() < 5]
    for campus in {k["campus_id"] for k in s.klass.values()}:
        for d in days:
            off = d.month == 12 and d.day == 25
            s.run(
                "insert into school_day (tenant_id, campus_id, on_date, kind, note) values (%s, %s, %s, %s, %s) on conflict (tenant_id, campus_id, on_date) do nothing",
                t, campus, d, "holiday" if off else "teaching", "Christmas" if off else None,
            )  # fmt: skip
    day_id = {(r["campus_id"], r["on_date"]): r["id"] for r in c.execute("select id, campus_id, on_date from school_day where kind = 'teaching'").fetchall()}
    rows, periods = [], {}
    for k in s.klass.values():
        g = k["grade_code"]
        shape, week = (PLAY, PLAY_WEEK) if g == "PG" else (EARLY, EARLY_WEEK) if g in ("N", "K1", "K2") else (PRIMARY, PRIMARY_WEEK)
        if g not in periods:
            periods[g] = [
                s.one("insert into period (tenant_id, grade_code, ord, starts_at, ends_at, label, fixed) values (%s, %s, %s, %s, %s, %s, %s) returning id", t, g, i, a, b, label, fixed)
                for i, (a, b, label, fixed) in enumerate(shape, 1)
            ]
        seen: dict[str, int] = {}
        slot = {"PG": 0, "N": 1, "K1": 2, "K2": 3}.get(g, int(g[1:]) if g[0] == "G" else 0)
        first_of: dict[str, int] = {}
        plan = []
        for d in days:
            lesson = 0
            for (_, _, _, fixed), pid in zip(shape, periods[g], strict=True):
                if fixed:
                    plan.append((d, pid, None, 0))
                    continue
                # each grade's lessons start one place on, so two grades never look alike
                todays = week[d.weekday()]
                subject = todays[lesson] if g == "G2" else todays[(lesson + slot) % len(todays)]
                if d == TODAY and subject not in first_of:
                    first_of[subject] = seen.get(subject, 0)
                plan.append((d, pid, subject, seen.get(subject, 0)))
                seen[subject] = seen.get(subject, 0) + 1
                lesson += 1
        for d, pid, subject, nth in plan:
            sd = day_id.get((k["campus_id"], d))
            if not sd:
                continue
            state = "done" if d < TODAY else "planned"
            if subject is None:
                rows.append((t, k["id"], sd, pid, None, "fixed", state, "", None))
                continue
            i = nth - first_of.get(subject, 0)
            code, text = None, ""
            if (g, subject) in mine:
                code = mine[(g, subject)][i % len(mine[(g, subject)])]
            elif band_acts.get((g, subject)):
                code, text = band_acts[(g, subject)][i % len(band_acts[(g, subject)])]
            else:
                words = TOPICS.get(subject) or ["Songs and stories", "Colours and shapes", "Move like an animal"]
                text = words[(i + slot) % len(words)]
            rows.append((t, k["id"], sd, pid, subject, "subject", state, text, code))
    c.cursor().executemany(
        "insert into session (tenant_id, school_class_id, school_day_id, period_id, subject_code, kind, state, planned, text, activity_code)"
        " values (%s, %s, %s, %s, %s, %s, %s, true, %s, %s)",
        rows,
    )
    # the fortnights these lessons sit in, put live
    first = monday - dt.timedelta(days=28)
    year = s.one("select id from academic_year where tenant_id = %s and %s between starts_on and ends_on", s.t, TODAY)
    for i in range(4):
        lo = first + dt.timedelta(days=14 * i)
        s.run("insert into fortnight (tenant_id, academic_year_id, number, kind, starts_on, ends_on, state) values (%s, %s, %s, 'teaching', %s, %s, 'list_sent') on conflict do nothing", s.t, year, 12 + i, lo, lo + dt.timedelta(days=11))  # fmt: skip
    for label in ("G1 Gurukul", "G2 Gurukul", "G3 Gurukul"):
        for span, lo, hi in (("day", TODAY, TODAY), ("week", monday, monday + dt.timedelta(days=4)), ("fortnight", monday, monday + dt.timedelta(days=11))):
            materials_list.build(c, s.klass[label]["id"], span, lo, hi)
    # the store: what came in a fortnight ago, what each class took since, one item counted and one written off
    keeper, moves = s.who[MEENAL], []
    for code, _, _, left, least in ITEMS:
        out = max(2, left // 6)
        stock.set_minimum(c, keeper, "Gurukul", code, least)
        stock.stock_in(c, keeper, "Gurukul", code, left + out * 2 if left else 40)
        for label in ("G2 Gurukul", "G3 Gurukul") if left else ("G1 Gurukul", "G2 Gurukul"):
            stock.hand_out(c, keeper, "Gurukul", code, out if left else 20, label)
    for i, r in enumerate(c.execute("select id from stock_move order by seq").fetchall()):
        moves.append((ago(days=12 - 11 * i / (len(ITEMS) * 4)), r["id"]))
    with s.past():
        c.cursor().executemany("update stock_move set at = %s where id = %s", moves)
    print(f"timetable: {len(rows)} lessons and breaks over {len(days)} school days; {len(ITEMS)} items in the store")


# -------------------------------------------------------------------------------------------------------- Sports Day, and what else is on

STEPS = [  # (days before, title, whose job, how, do, don't, who has it this year)
    (45, "Fix the date and book the ground", "coordinator", "Ask for the ground from 7 am to 1 pm. Get the booking in writing.", ["Check the exam calendar first"], ["Do not book a Saturday: buses do not run"], MEENAL),
    (35, "Choose the races for each grade", "class_teacher", "Two races a child at most. One for fun, one for the house.", ["Give Nursery and K1 a race with a parent"], [], DEEPA),
    (28, "Put every child in a house and a race", "class_teacher", "Use the class list. Every child runs at least once.", ["Ask each child which race they want"], ["Do not leave a child as a spare"], BINA),
    (21, "Order medals, ribbons and chest numbers", "office", "Order 10 per cent extra ribbons. Every child gets one.", ["Take three quotes"], ["Do not pay the full amount in advance"], SURESH),
    (18, "Tell parents the date, the timings and what to wear", "coordinator", "Notice on the parent page and WhatsApp. Say where to park.", ["Send it before the holidays"], [], MEENAL),
    (14, "House flags made in art class", "class_teacher", "One flag for each house, designed by the children.", ["Start with a sketch on paper"], [], CHITRA),
    (12, "Relay teams and baton practice", "class_teacher", "Three practice slots a class on the timetable.", ["Practise the pass, not the running"], [], BINA),
    (10, "First aid, water and shade", "office", "First aid box checked, a doctor's number, two water points, two tents.", ["Keep a list of children with asthma at the desk"], [], SURESH),
    (7, "Parent helpers for lanes and the finish line", "coordinator", "Ten parents. Give each one a lane and a time.", ["Brief them the day before"], [], ASHA),
    (5, "Sound system and announcer", "office", "One mike that works outdoors, one spare.", ["Test it on the ground, not in the hall"], [], SURESH),
    (2, "Full rehearsal on the ground", "coordinator", "Walk the whole programme once with every class.", ["Time each race"], [], MEENAL),
    (0, "Lay out lanes, cones and batons by 7 am", "class_teacher", "Lanes for eight. Batons at the start line.", [], [], CHITRA),
    (-2, "Photos and a thank-you note to parents", "office", "Only children whose parents said yes to photos.", [], [], SURESH),
    (-3, "Write down what worked and what did not", "coordinator", "Ten minutes with everyone who ran it, on the event's Learnings.", [], [], MEENAL),
]  # fmt: skip
LEARNED = [
    ("worked", "Relay for every child, not only the fast ones. Parents stayed till the end.", DEEPA), ("worked", "House flags made by the children. Every class cheered for its own.", CHITRA),
    ("broke", "Water ran out by 10:30. Two points were not enough for the whole school.", SURESH), ("broke", "The mike could not be heard at the far end of the ground.", ASHA),
    ("change", "Start at 8:00, not 9:00. It was too hot for K1 by eleven.", ESHA), ("change", "Order medals three weeks before. Last year they came the evening before.", MEENAL),
]  # fmt: skip


def say(s: Story, thread: Any, lines: list[tuple]) -> list[Any]:
    """Messages in a chat: (who, words, when, and optionally who is tagged, the number of the line it answers)."""
    ids: list[Any] = []
    for who, words, when, *more in lines:
        tagged, answers = (list(more) + [None, None])[:2]
        ids.append(
            s.one(
                "insert into chat_message (tenant_id, thread_id, author_id, body, mentions, reply_to, created_at) values (%s, %s, %s, %s, %s::uuid[], %s, %s) returning id",
                s.t, thread, s.who[who], words, [s.who[x] for x in tagged or []], ids[answers] if answers is not None else None, when,
            )  # fmt: skip
        )
        for x in {who, *(tagged or [])}:
            s.run("insert into chat_member (thread_id, staff_id, tenant_id, joined_at) values (%s, %s, %s, %s) on conflict do nothing", thread, s.who[x], s.t, when)
        s.run("update chat_member set read_upto = %s where thread_id = %s and staff_id = %s", when, thread, s.who[who])
        s.run("update chat_thread set last_at = %s where id = %s", when, thread)
    return ids


def seen_by(s: Story, thread: Any, *who: str) -> None:
    s.run("update chat_member set read_upto = now() where thread_id = %s and staff_id = any(%s::uuid[])", thread, [s.who[w] for w in who])


def task(s: Story, by: str, title: str, owner: str, due: dt.date, made: dt.datetime, *, event: Any = None, urgent: bool = False, message: Any = None, state: str = "todo", time: str | None = None) -> Any:
    tid = s.as_(by).one("select task_add(%s, %s, %s, %s, %s, %s, %s)", title, s.who[owner], due, time, event, urgent, message)
    s.back("task", tid, made)
    if message:
        s.run("update chat_message set created_at = %s where task_id = %s and kind = 'system'", made, tid)
    move(s, tid, owner, state, made + dt.timedelta(days=1))
    return tid


def move(s: Story, tid: Any, who: str, state: str, when: dt.datetime, note: str | None = None) -> None:
    when = min(when, ago(5))
    if state == "done":
        s.as_(who).run("select task_done(%s, '{}', %s)", tid, note)
        s.run("update task set done_at = %s, seen_at = %s where id = %s", when, when, tid)
        s.run("update chat_message m set created_at = %s from chat_thread h where h.id = m.thread_id and h.task_id = %s and m.kind = 'system' and m.body = 'Done'", when, tid)
    elif state != "todo":
        s.run("update task set state = %s, seen_at = %s where id = %s", state, when, tid)


def events(s: Story) -> None:
    s.as_(MEENAL)
    pb = s.one("select playbook_save(null, 'Sports Day', 'event', 'Every child runs, every child is cheered, and nobody faints. The whole plan, kept from year to year.', %s)", s.who[MEENAL])
    step: list[Any] = []
    for i, (before, title, role, how, dos, donts, _) in enumerate(STEPS):
        step.append(s.one("select playbook_step_save(null, %s, %s, %s, %s, %s, %s, %s, %s, '[]')", pb, i, title, role, before, how, dos, donts))
    for name, purpose in (("Admissions open day", "Families walk through a real school day."), ("New educator's first week", "What a new colleague needs on day one, three and five.")):
        other = s.one("select playbook_save(null, %s, %s, %s, %s)", name, "job" if "week" in name else "event", purpose, s.who[MEENAL])
        for i, (title, before) in enumerate((("Say who looks after them", 7), ("Print the papers", 3), ("Walk through the day", 1))):
            s.run("select playbook_step_save(null, %s, %s, %s, 'coordinator', %s, null, '{}', '{}', '[]')", other, i, title, before)

    # last year's, run and learnt from
    then = TODAY - dt.timedelta(days=348)
    then += dt.timedelta(days=(4 - then.weekday()) % 7)
    assign = [{"step_id": str(x), "owner_id": str(s.who[y[6]])} for x, y in zip(step, STEPS, strict=True)]
    last = s.one("select event_make(%s, %s, %s, %s, null, %s)", f"Sports Day {then.year}", then, s.who[MEENAL], pb, Jsonb(assign))
    s.run("update task set state = 'done', done_at = due_on + time '15:00', done_by = owner_id, seen_at = due_on, created_at = %s where event_id = %s", then - dt.timedelta(days=50), last)
    for kind, words, who in LEARNED:
        row = s.as_(who).one("select event_learning_add(%s, %s, %s)", last, kind, words)
        s.back("event_learning", row, dt.datetime.combine(then + dt.timedelta(days=3), dt.time(15), HERE))
    s.as_(MEENAL).run("select event_set(%s, null, null, null, 'done')", last)

    # this year's: the first Friday at least 17 days on
    day = TODAY + dt.timedelta(days=17)
    day += dt.timedelta(days=(4 - day.weekday()) % 7)
    ev = s.one("select event_make(%s, %s, %s, %s, null, %s)", f"Sports Day {day.year}", day, s.who[MEENAL], pb, Jsonb(assign))
    s.back("school_event", ev, at(-24, "11:00"))
    s.run("update task set created_at = %s where event_id = %s", at(-24, "11:00"), ev)
    t = {title: s.one("select id from task where event_id = %s and title = %s", ev, title) for _, title, *_ in STEPS}
    due = lambda title: s.one("select due_on from task where id = %s", t[title])  # noqa: E731
    for title, who, note in ((STEPS[0][1], MEENAL, "Booked, 7 am to 1 pm. Letter is with Suresh."), (STEPS[1][1], DEEPA, None), (STEPS[4][1], MEENAL, "On the parent page and sent.")):
        move(s, t[title], who, "done", dt.datetime.combine(due(title), dt.time(14, 20), HERE) - dt.timedelta(days=1), note)
    for title in (STEPS[2][1], STEPS[3][1], STEPS[5][1], STEPS[6][1]):
        s.run("update task set state = 'doing', seen_at = %s where id = %s", ago(days=6), t[title])
    s.run("update task set urgent = true where id = %s", t[STEPS[3][1]])
    s.run("update task set due_on = %s where id = %s", TODAY, t[STEPS[2][1]])
    s.run("update task set due_on = %s where id = %s", school_day(-1), t[STEPS[3][1]])
    # what last year taught, now a job this year
    task(s, MEENAL, "Four water points, not two (last year's learning)", SURESH, day - dt.timedelta(days=5), at(-9, "12:10"), event=ev)
    task(s, MEENAL, "Hire an outdoor speaker for the far end", ASHA, day - dt.timedelta(days=6), at(-9, "12:14"), event=ev, state="doing")
    task(s, MEENAL, "K1 and Nursery run first, done by 9:30", ESHA, day - dt.timedelta(days=4), at(-9, "12:20"), event=ev, state="done")

    # a task's own chat: a comment, a tag, an answer
    h = s.as_(MEENAL).one("select chat_for('task', %s)", t[STEPS[3][1]])
    say(s, h, [
        (SURESH, "Two quotes in. Third vendor says Thursday.", at(-3, "11:05")),
        (MEENAL, "Last year they came the evening before. Can we go with the second one today?", at(-2, "09:12"), [SURESH]),
        (SURESH, "Yes, but they need the final count of ribbons. @Bina how many in Grade 2 with the two new children?", at(-2, "09:40"), [BINA], 1),
        (BINA, "22 in Grade 2. Please add 3 extra, last year two broke.", at(-2, "10:20"), [SURESH], 2),
        (SURESH, "Done. 165 ribbons, 24 medals. Paying half now, half on delivery.", at(-1, "12:32"), [MEENAL]),
    ])  # fmt: skip
    seen_by(s, h, MEENAL, SURESH, BINA)
    h = s.as_(MEENAL).one("select chat_for('task', %s)", t[STEPS[2][1]])
    say(s, h, [
        (BINA, "All of Grade 2 has a race except Meher. She wants the relay but is not sure.", at(-2, "14:35")),
        (DEEPA, "Put her second. The second runner never starts and never finishes. It worked for Vivaan last year.", at(-2, "14:50"), [BINA], 0),
        (BINA, "She said yes this morning!", at(-1, "10:16"), [DEEPA], 1),
        (MEENAL, "Lovely. @Bina can you close the list today so Suresh can print the chest numbers?", spoke(70), [BINA]),
    ])  # fmt: skip
    seen_by(s, h, MEENAL, DEEPA)

    # the event's own chat, with a message that became a job
    h = s.as_(MEENAL).one("select chat_for('event', %s)", ev)
    m = say(s, h, [
        (MEENAL, f"Sports Day is on {day:%A %-d %B}. The plan is last year's with our six learnings put in. Please open your tasks.", at(-9, "12:30")),
        (DEEPA, "Races are fixed for every grade. Two for each child, nobody left out.", at(-8, "09:15")),
        (CHITRA, "Grade 3 has started the house flags. Red house drew a rocket.", at(-4, "13:40")),
        (ASHA, "Six parent helpers said yes so far. We need four more.", at(-2, "15:05")),
        (ESHA, "K1 parents are asking if grandparents can come.", at(-1, "09:25")),
        (MEENAL, "Yes, everyone is welcome. I will add it to the notice.", at(-1, "09:31"), None, 4),
        (CHITRA, "We have only 6 batons and two are cracked. We need 8 for the relay.", spoke(95), [SURESH]),
    ])  # fmt: skip
    s.run("insert into chat_member (thread_id, staff_id, tenant_id) select %s, id, tenant_id from staff where id = any(%s::uuid[]) on conflict do nothing", h, [s.who[x] for x in (BINA, SURESH, FARAH)])
    task(s, MEENAL, "Buy 4 new relay batons", SURESH, school_day(2), spoke(88), event=ev, message=m[-1])
    say(s, h, [(SURESH, "On it. They will be here before the next practice.", spoke(80), [CHITRA])])
    seen_by(s, h, MEENAL, DEEPA, CHITRA)

    # what else is on
    concert = s.as_(MEENAL).one("select event_make('Winter concert', %s, %s, null, null, '[]')", school_day(-4), s.who[ASHA])
    for title, who in (("Song list from each class", CHITRA), ("Stage and lights", SURESH), ("Programme printed", SURESH), ("Order of classes", ASHA)):
        task(s, MEENAL, title, who, school_day(-6), at(-15, "10:00"), event=concert, state="done")
    for kind, words, who in (("worked", "Short songs, two minutes each. Nobody got restless.", ASHA), ("broke", "Children waited 40 minutes backstage with nothing to do.", BINA), ("change", "Keep a story corner backstage with one educator.", BINA)):
        s.as_(who).run("select event_learning_add(%s, %s, %s)", concert, kind, words)
    s.as_(MEENAL).run("select event_set(%s, null, null, null, 'done')", concert)
    for name, on, who, jobs in (
        ("Parent and educator meetings", school_day(18), DEEPA, [("Send the time slots to parents", BINA, 5), ("Child reports ready to share", BINA, 9), ("Rooms and chairs", SURESH, 11)]),
        ("Grandparents' morning", school_day(23), ESHA, [("Ask each class for one song", ESHA, 12), ("Tea and snacks for 120", SURESH, 18)]),
        ("Science fair", school_day(38), CHITRA, [("Each class picks its question", CHITRA, 15), ("Judges from two nearby schools", DEEPA, 22)]),
    ):  # fmt: skip
        e = s.as_(MEENAL).one("select event_make(%s, %s, %s, null, null, '[]')", name, on, s.who[who])
        for title, owner, n in jobs:
            task(s, MEENAL, title, owner, school_day(n), at(-3, "10:00"), event=e)
    print(f"events: Sports Day on {day}, planned from {then}")


# ------------------------------------------------------------------------------------------------------------------------------- chats


def chats(s: Story) -> None:
    # Staff notices
    h = s.as_(MEENAL).one("select chat_for('notices', null)")
    say(s, h, [(MEENAL, "School is closed on Friday 25 December. Attendance for the week closes on Thursday at 11.", at(-2, "08:40")),
               (MEENAL, "Fire drill tomorrow at 10:30. Walk, do not run. Meet at the banyan tree.", at(-1, "16:10"))])  # fmt: skip
    # Meenal and Bina
    h = s.as_(MEENAL).one("select chat_direct(%s)", s.who[BINA])
    m = say(s, h, [
        (BINA, "Meher read the whole page aloud today. First time in front of the class.", at(-3, "13:20")),
        (MEENAL, "That is big. Did you put it in her notes?", at(-3, "13:31")),
        (BINA, "Yes, spoke it while walking to the staff room. Took ten seconds.", at(-3, "13:34"), None, 1),
        (MEENAL, "Can you take Chitra's lunch duty on Thursday? She has asked for leave.", at(-1, "15:02")),
        (BINA, "Yes, no problem.", at(-1, "15:10"), None, 3),
        (MEENAL, "And please share how you did the bundles of ten lesson with Asha. Grade 1 needs it in January.", spoke(55)),
    ])  # fmt: skip
    task(s, MEENAL, "Show Asha the bundles of ten lesson", BINA, school_day(1), spoke(52), message=m[-1])
    # Grade 2's own chat
    h = s.as_(BINA).one("select chat_for('class', %s)", s.klass["G2 Gurukul"]["id"])
    say(s, h, [
        (BINA, "Bean plants: only the cup with light and water has a shoot. The children guessed it right.", at(-4, "11:25")),
        (MEENAL, "Please take a photo for the class wall.", at(-4, "11:40")),
        (BINA, "Third maths paper is marked. Exchange in the ones is still hard for seven children. I am doing it again with sticks.", at(-2, "15:20")),
        (MEENAL, "Good. Show me on Thursday how the seven are doing.", at(-2, "15:32"), [BINA], 2),
    ])  # fmt: skip
    seen_by(s, h, BINA)
    # a room of educators
    s.as_(MEENAL)
    h = s.one("select chat_room(null, 'Primary educators', %s::uuid[], '{}')", [s.who[x] for x in (ASHA, BINA, CHITRA, DEEPA)])
    say(s, h, [
        (ASHA, "Has anyone got a good game for number bonds to 20?", at(-3, "08:20")),
        (CHITRA, "Dominoes. Match any two that make 20. I have a set in the G3 cupboard.", at(-3, "08:24"), [ASHA], 0),
        (ASHA, "Used it. They did not want to stop for lunch!", at(-2, "13:05"), [CHITRA], 1),
        (DEEPA, "Can we swap Thursday's period 5? I need the ground for relay practice.", at(-1, "12:50"), [BINA]),
        (BINA, "Take it. We will do music then.", at(-1, "12:58"), [DEEPA], 3),
    ])  # fmt: skip
    seen_by(s, h, MEENAL, BINA)
    h = s.as_(BINA).one("select chat_direct(%s)", s.who[CHITRA])
    say(s, h, [(CHITRA, "Thank you for taking Thursday lunch duty!", spoke(35))])
    # everyday jobs that came from people, not events
    task(s, MEENAL, "Swap the reading corner books for January", BINA, school_day(3), at(-4, "10:00"))
    task(s, MEENAL, "Send the bean plant photos for the class wall", BINA, school_day(0), at(-1, "11:45"), state="doing")
    task(s, FOUNDER, "One page on how Grade 2 uses the sticks", MEENAL, school_day(4), at(-2, "18:05"))
    task(s, MEENAL, "Fix the tap in the K2 washroom", SURESH, school_day(0), at(-1, "09:05"), urgent=True)
    # the rota
    for title, place, days, a, b, who in (
        ("Gate, morning", "Main gate", [1, 2, 3, 4, 5], "08:10", "08:30", ASHA), ("Lunch", "Dining hall", [2, 4], "12:05", "12:45", BINA), ("Lunch", "Dining hall", [1, 3, 5], "12:05", "12:45", CHITRA),
        ("Bus and pickup", "Back gate", [1, 3, 5], "14:30", "14:50", DEEPA), ("Bus and pickup", "Back gate", [2, 4], "14:30", "14:50", ESHA),
    ):  # fmt: skip
        s.run("insert into duty (tenant_id, title, place, weekdays, starts_at, ends_at, staff_id, valid_from, made_by) values (%s, %s, %s, %s, %s, %s, %s, %s, %s)", s.t, title, place, days, a, b, s.who[who], TODAY - dt.timedelta(days=60), s.who[MEENAL])  # fmt: skip
    print(f"chats: {s.one('select count(*) from chat_message')} messages")


# --------------------------------------------------------------------------------------------------------------------- parents' tickets


def ticket(s: Story, label: str, child: Any, type_code: str, body: str, opened: dt.datetime, answer: str | None = None, by: str = BINA, after: float = 0, steps: int = 0, away: tuple | None = None) -> None:
    fam = s.one("select family_id from family_child where child_id = %s", child)
    parent = s.one("select id from parent where family_id = %s order by relation desc limit 1", fam)
    kind = type_code if type_code in ("absence", "grievance") else "concern"
    req = s.one(
        "insert into pii.parent_request (tenant_id, family_id, parent_id, child_id, kind, type_code, body, absent_from, absent_to, channel, created_at)"
        " values (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'page', %s) returning id",
        s.t, fam, parent, child, kind, type_code, body, *(away or (None, None)), opened,
    )  # fmt: skip
    tid, level = s.c.execute("select id, level from ticket where request_id = %s", (req,)).fetchone().values()
    due = tickets.price(s.c, s.t, level, opened)
    s.run("update ticket set reply_due = %s where id = %s", due, tid)
    for n in range(steps):
        s.run("insert into ticket_event (tenant_id, ticket_id, kind, actor, step, due, sent_to, level, at) values (%s, %s, 'escalated', 'engine', %s, %s, 1, %s, %s)", s.t, tid, n + 1, due, level, due + dt.timedelta(minutes=2 + 240 * n))  # fmt: skip
    if answer:
        s.run("update pii.parent_request set answer = %s, answered_by = %s, answered_at = %s where id = %s", answer, f"{by}@example.test", min(opened + dt.timedelta(minutes=after), ago(4)), req)


OLD = [  # what a term of tickets looks like: (type, what the parent wrote, what the school answered)
    ("absence", "She has a family function and will miss two days.", "Thank you for telling us. I will send the work home."), ("health", "He has a mild cough. Warm water only please.", "Noted. He had warm water at snack and lunch."),
    ("belongings", "His blue sweater did not come home.", "Found it in the music room. It is in his bag."), ("pickup", "Her uncle will pick her up today.", "Thank you. We will check his ID at the gate."),
    ("food", "The tiffin came back full again.", "He ate half today. I will sit with him tomorrow."), ("academics", "How can we help with reading at home?", "Ten minutes a day, you read a line and she reads a line. I have sent a book."),
    ("transport", "The bus was 20 minutes late.", "Sorry about that. The driver took a diversion. It is back on the usual road."), ("uniform", "Where do we buy the sports T-shirt?", "From the school office, sizes 24 to 32."),
    ("events", "What time is the concert?", "Gates open at 9:30 and we start at 10:00."), ("peer", "Someone keeps taking his pencil box.", "I spoke to both children together. They have agreed to share the big box. I will watch this week."),
]  # fmt: skip


def parents_ask(s: Story) -> None:
    meher, kian = s.child("Meher"), s.child("Kian")
    # eight weeks answered: most well inside the time, a few late
    n = 0
    for label, who in (("G1 Gurukul", ASHA), ("G2 Gurukul", BINA), ("G3 Gurukul", CHITRA), ("G4 Gurukul", DEEPA), ("G5 Gurukul", DEEPA), ("K2 Gurukul", ESHA), ("K1 Gurukul", FARAH)):
        for i in range(9):
            kid, (kind, asked, told) = R.choice(s.kids[label]), OLD[(i + n) % len(OLD)]
            opened = at(-R.randint(3, 38), f"{R.randint(8, 15):02d}:{R.randint(0, 59):02d}")
            away = (opened.date() + dt.timedelta(days=1), opened.date() + dt.timedelta(days=2)) if kind == "absence" else None
            slow = i == 4
            ticket(s, label, kid["id"], kind, asked, opened, told, SURESH if kind in ("transport", "uniform", "events") else who, 1900 if slow else R.randint(9, 170), 1 if slow else 0, away)
            n += 1
    ticket(s, "", meher, "academics", "Meher says the maths paper was hard. What should we do at home?", at(-12, "19:10"), "She is adding well. When the ones are not enough she forgets to open a ten. Play shop with ten rupee notes and coins for ten minutes. I will tell you how the next paper goes.", BINA, 790)  # fmt: skip
    # Bina's six open today
    ticket(s, "", meher, "health", "Meher has a slight cold. The syrup is in her bag, please give it after lunch.", ago(42))
    ticket(s, "", s.kid("G2 Gurukul", "Ishita"), "pickup", "Her grandfather will pick her up at 2:30 today, not the bus.", ago(24))
    ticket(s, "", s.kid("G2 Gurukul", "Ayaan"), "academics", "He is stuck on take away sums and gets upset at homework time. Can you show us how you teach it in class?", at(-3, "09:05"), steps=2)
    ticket(s, "", s.kid("G2 Gurukul", "Kiara"), "belongings", "Her water bottle with the yellow lid did not come home on Friday.", at(-1, "08:50"))
    ticket(s, "", s.kid("G2 Gurukul", "Neel"), "absence", "We are travelling for a wedding. He will be away for three days.", at(-1, "20:15"), away=(school_day(4), school_day(6)))
    ticket(s, "", s.kid("G2 Gurukul", "Rudra"), "food", "He says he does not get time to finish his tiffin. Please check.", at(-1, "14:40"))
    # the rest of the school, each to whoever owns that kind of question
    ticket(s, "", s.kid("G4 Gurukul", "Dhruv"), "injury", "He came home with a swollen finger after football. What happened?", ago(38))
    ticket(s, "", s.kid("G3 Gurukul", "Arjun"), "meeting", "Can we meet the educator this week? We would like to talk about his reading.", at(-1, "15:30"))
    ticket(s, "", s.kid("K1 Gurukul", "Avni"), "upset", "She cried on the way to school two days in a row and will not say why.", at(-1, "11:20"), steps=1)
    ticket(s, "", s.kid("G1 Gurukul", "Rohan"), "transport", "Can the evening bus drop us at the next corner? The road is dug up.", at(-1, "17:05"))
    ticket(s, "", s.child("Tara", "Limaye"), "academics", "Tara counts on her fingers for every sum. Should we stop her?", at(-1, "18:20"))
    ticket(s, "", s.kid("G1 Gurukul", "Aarav"), "belongings", "His lunch box went home with someone else. Ours is the blue one.", ago(64))
    ticket(s, "", s.kid("G1 Gurukul", "Siya"), "health", "She has a dentist visit and will come at 10 tomorrow.", ago(33))
    ticket(s, "", s.child("Ishaan", "Phadke"), "academics", "Ishaan finishes his homework in five minutes. Can he have something harder?", at(-1, "19:05"))
    ticket(s, "", s.kid("G3 Gurukul", "Kavya"), "peer", "Two girls told her she cannot sit with them at lunch. She did not want to come today.", ago(51))
    ticket(s, "", s.kid("G5 Gurukul", "Anaya"), "uniform", "Is the house T-shirt needed for Sports Day or is the white one fine?", ago(130))
    ticket(s, "", s.kid("K2 Gurukul", "Zoya"), "events", "Can grandparents come for Sports Day?", at(-1, "10:05"))
    ticket(s, "", kian, "daycare", "Kian needs daycare till 6 on Thursday. Is there a place?", at(-1, "12:15"), "Yes, there is a place. He is booked till 6.", SURESH, 95)
    s.as_(MEENAL)
    for title, body, on, until, grades in (
        ("Sports Day", "Gates open at 7:45 and we start at 8:00. Sports shoes, house T-shirt, a cap and a water bottle. Grandparents are welcome.", None, 20, None),
        ("Closed for Christmas", "School is closed on Friday 25 December.", dt.date(TODAY.year, 12, 25), 0, None),
        ("Bring a leaf", "Grade 2 is printing with leaves. Please send two dry leaves of different shapes.", None, 4, ["G2"]),
    ):  # fmt: skip
        if on is None or on >= TODAY:
            last = on or TODAY + dt.timedelta(days=until)
            day = s.one("select on_date from school_event where name like 'Sports Day%%' and state = 'planning'") if title == "Sports Day" else on
            s.run("select notice_publish(%s, %s, %s, %s, %s)", title, body, day, max(last, day or last), grades)
    print(f"tickets: {s.one('select count(*) from ticket')}, {s.one('''select count(*) from ticket where state = 'open' ''')} open")


# ----------------------------------------------------------------------------------------------------------- papers, reports, notes

PAPERS = [("ADD.2D1D", "Medium", 34), ("ADD.2D2D", "Medium", 24), ("SUB.2D1D", "Medium", 13), ("SUB.2D2D", "Medium", 3)]  # skill, level, school days ago
SLIPS = ((1, 4, 6, 9), (2, 7), (0, 3, 5, 8, 10), (4, 9))  # which sums Meher gets wrong on each paper
SAYS = {  # Meher's notes for her parents, in her educator's words: ([child] is put in by the page)
    0: (["[child] adds a two-digit and a one-digit number with care.", "She checks her answer by counting on."], ["When the ones make more than ten, the ten sometimes gets left behind."], ["At the shop, ask [child] to add two prices in her head and tell you how."]),
    3: (["[child] now takes away two-digit numbers and shows her working.", "She tells you why a ten has to be opened. That is new this month."],
        ["Sometimes she takes the smaller number from the bigger one, whichever is on top. We are practising with bundles of sticks."],
        ["Play shop with ten rupee notes and coins. Ask [child] to pay 17 out of 42 and explain what she did."]),
}  # fmt: skip


def papers(s: Story) -> None:
    """Each class's papers this term and, for the one child its story follows, the notes to her parents: signed ones, and three more
    children's written and waiting for the educator to read."""
    followed = {"G2": ("Meher", FAMILY[0], BINA, PAPERS, SLIPS, SAYS)}
    for (last, _, _, children), band, who in zip(seed_classes.FAMILIES, ("G1", "G3"), (ASHA, CHITRA), strict=True):
        followed[band] = (children[0][0], last, who, seed_classes.PAPERS[band], seed_classes.SLIPS[band], seed_classes.SAYS[band])
    for band, (first, last, who, sets, slips, says) in followed.items():
        class_papers(s, band, s.child(first, last), who, sets, slips, says)
    kian = s.child("Kian")
    s.run("insert into consent (tenant_id, child_id, decision, given_by, how, recorded_by) values (%s, %s, 'given', 'mother', 'joining form', 'staging demo seed')", s.t, kian)
    s.c.commit()
    print(f"papers: {s.one('select count(*) from capture')} marked, {s.one('select count(*) from parent_note')} notes to parents")


def class_papers(s: Story, band: str, meher: Any, educator: str, sets: Any, slips: Any, says: Any) -> None:
    c, by = s.c, f"{educator}@example.test"
    label = f"{band} Gurukul"
    kids = s.kids[label]
    better = {k["id"]: R.uniform(0.74, 0.99) for k in kids}
    qr = iter(range(1000 * int(band[1]) + 1, 1000 * int(band[1]) + 999))
    keys = {}
    for n, (skill, level, back) in enumerate(sets):
        w = c.execute(
            "select id, item_ids from sheet_template where source = 'library' and retired_at is null and band = %s and skill_set_code = %s and difficulty = %s order by code limit 1", (band, skill, level)
        ).fetchone()
        if not w:
            print(f"  no worksheet for {skill} {level}")
            continue
        items = [c.execute("select id, spec, responses from item where id = %s", (i,)).fetchone() for i in w["item_ids"]]
        sat = school_day(-back)
        week = sat - dt.timedelta(days=sat.weekday())
        newest = n == len(sets) - 1
        for k in kids:
            code = f"DEMO{next(qr):04d}"
            sheet = s.one(
                "insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, week, section, kind, print_status, approved_by, approved_at, printed_at, created_at)"
                " values (%s, %s, %s, %s, %s, %s, 'assessment', 'returned', %s, %s, %s, %s) returning id",
                s.t, code, w["id"], k["id"], week, label, by, at(-back, "08:00"), at(-back, "08:10"), at(-back, "08:00"),
            )  # fmt: skip
            if newest and k["roll_no"] in ("7", "15"):  # away that day: nothing handed in
                continue
            cap = s.one(
                "insert into capture (tenant_id, path, pages, status, sheet_instance_id, qr_read, created_at) values (%s, %s, 1, 'processed', %s, %s, %s) returning id",
                s.t, f"{code}.pdf", sheet, code, at(-back, "10:30"),
            )  # fmt: skip
            sure = min(0.96, better[k["id"]] + 0.05 * n - (0.12 if skill.startswith("SUB") else 0))
            waits = newest and k["roll_no"] in ("18", "20")  # two copies still to check
            for i, it in enumerate(items):
                r = it["responses"][0]
                wrong = [(m, v) for m, v in (r.get("misconceptions") or {}).items() if m != "M_WRONG_OP" and str(v) != str(r["answer"])]
                roll = R.random()
                if k["id"] == meher:  # her own story: the ten left behind, then found; last, the smaller digit from the bigger one, twice
                    roll = 0.9 if i in slips[n] else 0.0
                    sure = 0.5
                state = "correct" if roll < sure or not wrong else "blank" if roll > 0.96 else "wrong"
                # the class's own mistake first: the exchange
                mistake, wrote = (None, r["answer"]) if state == "correct" else (None, "") if state == "blank" else R.choice([x for x in wrong if k["id"] == meher and "SMALL_FROM" in x[0]] or [x for x in wrong if "FACT" not in x[0]] or wrong)
                if waits and i in (2, 4):
                    state = "needs_teacher"
                res = s.one(
                    "insert into item_result (tenant_id, capture_id, item_id, rid, raw_read, status, misconception_codes, working_shown) values (%s, %s, %s, %s, %s, %s, %s, %s) returning id",
                    s.t, cap, it["id"], r["rid"], json.dumps({"child_answer": str(wrote), "answer_state": "written" if str(wrote) else "blank", "confidence": 95 if state != "needs_teacher" else 58, "why": "" if state != "needs_teacher" else "the digit could be a 1 or a 7"}),
                    state, [mistake] if mistake and state == "wrong" else [], "full" if state == "wrong" and R.random() < 0.6 else "none",
                )  # fmt: skip
                if state in ("wrong", "blank"):
                    s.run("insert into read_correction (tenant_id, child_id, capture_id, item_result_id, model_read, human_read, by, created_at) values (%s, %s, %s, %s, %s, %s, %s, %s)", s.t, k["id"], cap, res, str(wrote), str(wrote), by, at(-back + 1, "15:00"))  # fmt: skip
            if not waits:
                s.run("select confirm_results(%s, %s, %s)", k["id"], by, cap)
                s.run("update item_result set confirmed_at = %s where capture_id = %s", at(-back + 1, "15:10"), cap)
        keys[n] = s.one("select assessment_key from paper_assessment where sheet_instance_id in (select id from sheet_instance where child_id = %s and sheet_template_id = %s)", meher, w["id"])
    # consent, then the notes: Meher's two signed, three more written and waiting for Bina to read
    for k in kids[:16] + [x for x in kids if x["id"] == meher]:
        if not s.one("select 1 from consent where child_id = %s", k["id"]):
            s.run("insert into consent (tenant_id, child_id, decision, given_by, how, recorded_by) values (%s, %s, 'given', 'mother', 'joining form', 'staging demo seed')", s.t, k["id"])
    c.commit()
    for n, parts in says.items():
        note(s, meher, keys[n], parts, sets[n][2], by, sign=True)
    last = len(sets) - 1
    for k in [x for x in kids if x["id"] != meher and x["roll_no"] not in ("7", "15", "18", "20")][:3]:
        note(s, k["id"], keys[last], seed_classes.DRAFT[band], sets[last][2], by, sign=False)


def note(s: Story, child: Any, key: str, parts: tuple, back: int, by: str, *, sign: bool) -> None:
    facts = assessment_note.facts(s.c, child, key)
    if not facts:
        print("  no facts for a note")
        return
    day = school_day(-back)
    body = json.dumps({"facts": facts, "draft": dict(zip(("where_now", "effort_next", "at_home"), parts, strict=True))}, ensure_ascii=False, default=str)
    nid = s.one("insert into parent_note (tenant_id, child_id, week, body, prompt_version, assessment_key, created_at) values (%s, %s, %s, %s, 1, %s, %s) returning id", s.t, child, day - dt.timedelta(days=day.weekday()), body, key, at(-back + 1, "15:30"))  # fmt: skip
    s.c.commit()  # a signature is its own transaction (ADR 0196)
    if sign:
        s.run("update parent_note set approved_by = %s, approved_sha = encode(sha256(convert_to(body, 'UTF8')), 'hex') where id = %s", by, nid)
        s.c.commit()
        with s.past():
            s.run("update parent_note set approved_at = %s where id = %s", at(-back + 2, "15:40"), nid)
        s.c.commit()


SEEN = [  # what adults saw of Meher: (school days ago, area, theme, colour, words, typed or spoken, who)
    (36, "courage", "avoids_new_things", "amber", "Stood by the wall when we tried the new obstacle course. Joined for the last round when a friend held her hand.", "typed", BINA),
    (33, "expression", "quiet_in_group", "amber", "Knew the answer in circle time but told only me, very softly.", "voice", BINA),
    (29, "critical_thinking", "gives_up_quickly", "amber", "Put her pencil down after one try at the take away sum. Said I can't do this one.", "voice", BINA),
    (24, "empathy", "helps_others", "green", "Sat with the new boy at lunch without being asked and showed him where the plates go.", "voice", CHITRA),
    (20, "empathy", "upset_easily", "red", "Cried at the gate three mornings this week and did not want to let go of her mother's hand.", "typed", BINA),
    (16, "curiosity", "brings_from_home", "green", "Brought a bird's feather from home and asked why it does not get wet.", "typed", BINA),
    (11, "critical_thinking", "tries_another_way", "green", "Got 53 take away 28 wrong, opened a bundle and tried again without being told.", "voice", BINA),
    (8, "expression", "explains_thinking", "green", "Explained to her table why we exchange a ten for ten ones. Used the sticks to show it.", "voice", BINA),
    (5, "expression", "explains_thinking", "green", "Told the class how her cup with no light went yellow, and what she would change.", "voice", MEENAL),
    (3, "expression", "explains_thinking", "green", "Read a whole page aloud in front of the class, then said how Avni felt and why.", "voice", BINA),
    (1, "courage", "tries_new_things", "green", "Said yes to the relay. She will run second.", "typed", BINA),
]  # fmt: skip
OTHERS = [("curiosity", "asks_why", "green", "Asked why the moon was out in the morning."), ("self_control", "waits_turn", "green", "Waited for a turn on the slide and let a smaller child go first."), ("body", "team_play", "green", "Cheered for the other team in relay practice."),
          ("creativity", "makes_and_builds", "green", "Built a bridge from sticks that held four books."), ("independence", "waits_for_adult", "amber", "Waited for me to open the paint. Opened it alone when I counted to five."), ("critical_thinking", "spots_patterns", "green", "Saw that the ones repeat down the hundred square.")]  # fmt: skip


def noticed(s: Story) -> None:
    def put(child: Any, label: str, back: int, area: str, theme: str, colour: str, words: str, how: str, who: str) -> Any:
        return s.one(
            "insert into pii.observation (tenant_id, child_id, class_id, observed_on, area, theme, signal, words, source, observed_by, created_at) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) returning id",
            s.t, child, s.klass[label]["id"], school_day(-back), area, theme, colour, words, how, s.who[who], at(-back, "14:40"),
        )  # fmt: skip

    for (last, _, _, children), label, who in zip(seed_classes.FAMILIES, ("G1 Gurukul", "G3 Gurukul"), (ASHA, CHITRA), strict=True):
        first = children[0][0]
        for back, *rest in seed_classes.SEEN[first]:
            put(s.child(first, last), label, back, *rest, who)
    meher = s.child("Meher")
    for back, *rest in SEEN:
        row = put(meher, "G2 Gurukul", back, *rest)
        if rest[2] == "red":
            s.run("update pii.observation set follow_up_closed_at = %s, follow_up_closed_by = %s, follow_up_note = %s where id = %s", at(-15, "15:00"), s.who[BINA], "Spoke to her mother: her grandmother had gone back to Nagpur. Meher now waters the class plants first thing. No tears since.", row)  # fmt: skip
    for label, who in (("G2 Gurukul", BINA), ("G1 Gurukul", ASHA), ("G3 Gurukul", CHITRA), ("K2 Gurukul", ESHA)):
        for i, k in enumerate(s.kids[label][:9]):
            if k["id"] != meher:
                put(k["id"], label, R.randint(1, 20), *OTHERS[i % len(OTHERS)], R.choice(("typed", "voice")), who)
    # how lessons went, said in ten seconds after class
    for who, label, went in (
        (BINA, "G2 Gurukul", [("mixed", "Sticks worked. Five children needed a second go at opening the bundle."), ("well", "The class shop was loud and everyone was adding."), ("not", "Too long. Half the class had stopped listening by the third pair."), ("well", "The feely bag got even the quiet ones talking."), ("not", "Reading in pairs went too fast for four children. Next time in threes.")]),
        (ASHA, "G1 Gurukul", [("well", "Dominoes for number bonds. Nobody wanted lunch."), ("mixed", "Good start, then the glue ran out.")]),
        (CHITRA, "G3 Gurukul", [("well", "Flags came out beautifully."), ("not", "The floating test needs more water tubs. Children waited.")]),
        (ESHA, "K2 Gurukul", [("well", "They asked to do it again."), ("mixed", "Lovely story, but too long for the end of the day.")]),
    ):  # fmt: skip
        taught = s.c.execute(
            "select x.id, x.school_class_id, x.activity_code, d.on_date from session x join school_day d on d.id = x.school_day_id where x.school_class_id = %s and x.kind = 'subject' and d.on_date < %s order by d.on_date desc, x.id limit 24",
            (s.klass[label]["id"], TODAY),
        ).fetchall()
        for (how, words), x in zip(went, taught[::4], strict=False):
            s.run("insert into lesson_feedback (tenant_id, session_id, class_id, on_day, activity_code, staff_id, went, words, created_at) values (%s, %s, %s, %s, %s, %s, %s, %s, %s)", s.t, x["id"], x["school_class_id"], x["on_date"], x["activity_code"], s.who[who], how, words, dt.datetime.combine(x["on_date"], dt.time(14, 35), HERE))  # fmt: skip
    print(f"notes on children: {s.one('select count(*) from pii.observation')}")


# ----------------------------------------------------------------------------------------------------------------- the people, one to one

TALKS = [  # (with, school days ago, summary, what was said, [(action, whose, due in school days, done)])
    (BINA, 30, "Settling well in Grade 2. Wants help with children who finish early. Agreed to try a challenge shelf.", "Bina said the first month went by quickly. Four children finish in ten minutes and then disturb the others.",
     [("Set up a challenge shelf with ten cards", BINA, -24, True), ("Share the fast finishers list from last year", MEENAL, -27, True)]),
    (BINA, 14, "The challenge shelf works. Now the worry is exchange in take away: nine children lose the ten. Bina will teach it with sticks and tell us how it goes.", "Shelf is used every day. The second maths paper showed nine children writing the smaller digit from the bigger one.",
     [("Teach exchange with bundles of sticks", BINA, -8, True), ("Get 500 ice cream sticks and rubber bands", MEENAL, -11, True), ("Sit in on one maths lesson", MEENAL, 1, False)]),
    (BINA, 4, "Exchange is better: nine children down to seven. Meher spoke in front of the class. Next, reply to parents the same day and share the sticks lesson with Grade 1.", "We looked at the third paper together. Bina feels parents' messages pile up on Mondays.",
     [("Reply to parent tickets before 3 pm each day", BINA, 2, False), ("Record a two minute video of the sticks lesson", BINA, 5, False), ("Free Bina's Monday first period for replies", MEENAL, 3, False)]),
    (ASHA, 6, "Grade 1 loves the number bond games. Needs a second pair of hands for reading groups.", "Asha showed the reading levels of her class.", [("Find a parent volunteer for reading", MEENAL, 4, False), ("Group the class into four reading levels", ASHA, -1, False)]),
    (CHITRA, 9, "House flags are a hit. Wants to lead the science fair this year.", "Chitra has a plan for the science fair.", [("Write the science fair plan on one page", CHITRA, 6, False)]),
    (DEEPA, 11, "Two grades is a stretch in the exam weeks. We will move one duty away from Deepa.", "Deepa teaches Grade 4 and 5 and has three duties a week.", [("Move one pickup duty to Esha", MEENAL, -6, True)]),
]  # fmt: skip


def one_to_ones(s: Story) -> None:
    if not s.one("select to_regclass('pii.one_to_one')"):
        print("1:1s: this version has none")
        return
    for who, back, summary, words, actions in TALKS:
        o = s.one("insert into pii.one_to_one (tenant_id, with_staff, held_by, held_on, words, summary, created_at) values (%s, %s, %s, %s, %s, %s, %s) returning id", s.t, s.who[who], s.who[MEENAL], school_day(-back), words, summary, at(-back, "15:40"))  # fmt: skip
        for title, owner, due, done in actions:
            s.run(
                "insert into task (tenant_id, title, owner_id, asked_by, due_on, source, one_to_one_id, state, done_at, done_by, created_at) values (%s, %s, %s, %s, %s, '1:1', %s, %s, %s, %s, %s)",
                s.t, title, s.who[owner], s.who[MEENAL], school_day(due), o, "done" if done else "todo", at(due, "14:00") if done else None, s.who[owner] if done else None, at(-back, "15:40"),
            )  # fmt: skip
    print(f"1:1s: {len(TALKS)}")


def the_rest(s: Story) -> None:
    """Today's register, leave, the family's daycare and clubs."""
    t, c = s.t, s.c
    for label, who in (("G1 Gurukul", ASHA), ("G2 Gurukul", BINA), ("G3 Gurukul", CHITRA), ("G4 Gurukul", DEEPA), ("K2 Gurukul", ESHA)):
        kids = [k for k in s.kids[label] if k["last_name"] != FAMILY[0]]
        away, late = (kids[4]["id"], kids[9]["id"]) if len(kids) > 9 else (None, None)
        for k in s.kids[label]:
            s.run("insert into register_mark (tenant_id, child_id, class_id, on_date, mark, marked_by, created_at) values (%s, %s, %s, %s, %s, %s, %s)", t, k["id"], s.klass[label]["id"], TODAY, "away" if k["id"] == away else "late" if k["id"] == late else "here", f"{who}@example.test", ago(30))  # fmt: skip
    r = s.one("select leave_ask(%s, %s, %s, 'whole', 'family', 'My sister''s engagement.')", s.who[CHITRA], school_day(2), school_day(2))
    s.back("leave_request", r, at(-1, "14:55"))
    r = s.one("select leave_ask(%s, %s, %s, 'first_half', 'sick', 'Dentist.')", s.who[FARAH], school_day(5), school_day(5))
    s.back("leave_request", r, at(-2, "10:15"))
    r = s.one("select leave_ask(%s, %s, %s, 'whole', 'training', 'Phonics workshop.')", s.who[ASHA], school_day(-7), school_day(-6))
    s.run("update leave_request set status = 'approved', decided_by = %s, decided_at = %s, created_at = %s where id = %s", f"{MEENAL}@example.test", at(-12, "16:00"), at(-13, "11:00"), r)
    kian, meher = s.child("Kian"), s.child("Meher")
    month = TODAY.replace(day=1)
    for name, child in (("Art club", meher), ("Football club", kian)):
        club = s.one("select id from club where name = %s", name)
        s.run("insert into club_place (tenant_id, club_id, child_id, from_month, joined_by) values (%s, %s, %s, %s, 'staging demo seed') on conflict do nothing", t, club, child, month)
    c.commit()


def tell(conn: db.Conn, tenant: Any) -> None:
    """The whole story, on the school `seed_demo.py` has made. Append-only rows are given their days with their rule off: only this
    database's owner can, and only for this connection."""
    conn.execute("update config set value = '{\"roles\": \"all\"}'::jsonb where key in ('work.on', 'work.ask')")
    conn.commit()
    s = Story(conn, tenant)
    day_and_materials(s)
    conn.commit()
    for part in (events, chats, parents_ask, papers, noticed, one_to_ones, the_rest, seed_trial.seats):
        part(s)
        conn.commit()
    s.run("update chat_thread h set last_at = m.at from (select thread_id, max(created_at) as at from chat_message group by 1) m where m.thread_id = h.id")
    conn.execute("insert into config (tenant_id, key, value) values (%s, 'fees.receipts', %s) on conflict do nothing", (tenant, Jsonb({"prefix": "CS", "from": "2026-04-01", "first_number": 1})))
    # last, a numbered receipt for every payment, as the fee desk's own command gives them
    print(f"receipts: {receipts.earlier(conn, tenant, 'staging demo seed', write=True)[0]['receipts']}")
    conn.commit()
