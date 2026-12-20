"""Grade 1 time, data and length questions (ADR 0245), from the G1 December evaluation's topics: days and months, the
clock to the hour and half hour, parts of the day, a calendar, tallies, Carroll diagrams, reading a table, comparing
and measuring lines. Each wrong option comes from one named mistake (`MISTAKES`); explained answers go to the educator.
Levels follow Cambridge Stage 1 where the school's G1 plan does: quarter past / to and calendar sums are left out.
"""

import random
from typing import Any

from engine.assess.geo_items import Fig, make, num, tick, written
from engine.assess.items import Item

MISTAKES = {
    "M_TIME_HANDS_SWAP": ("Reads the clock's hands the wrong way round", "Reads the long hand as the hour."),
    "M_TIME_HALF_NEXT": (
        "Reads half past by the next hour",
        "Half past 4 read as half past 5: the hour hand is past 4.",
    ),
    "M_TIME_ORDER_BACK": (
        "Gives the one before, not after",
        "Says the day or month before instead of the one after.",
    ),
    "M_TIME_SCHOOL_WEEK": ("Counts only school days in a week", "Says a week has 5 days."),
    "M_TIME_DAYPART": (
        "Mixes up the parts of the day",
        "Puts a morning thing in the evening, or the other way.",
    ),
    "M_CAL_NEXT_DAY": ("Takes a week as one day", "One week after the 9th given as the 10th."),
    "M_CAL_COLUMN": ("Reads the day from the next column", "Reads the date under the wrong day name."),
    "M_TALLY_CROSS_EXTRA": ("Counts the crossing line as one more", "A gate of five counted as 6."),
    "M_TALLY_NO_GATE": (
        "Draws five marks without the gate",
        "Thinks five upright marks are how five is shown.",
    ),
    "M_COUNT_ONE_OFF": ("Counts one too many or one too few", "Misses or counts twice one picture."),
    "M_CARROLL_ONE_FEATURE": (
        "Sorts by one feature only",
        "Places a shape by its shape and ignores the row.",
    ),
    "M_DATA_MOST_LEAST": ("Swaps most and least", "Names the smallest group when asked for the most."),
    "M_DATA_ADDS": ("Adds when asked how many more", "Gives the two counts added, not the difference."),
    "M_LEN_SWAP": ("Swaps longer and shorter", "Names the shorter line as the longer."),
    "M_LEN_COUNT_MARKS": ("Counts the marks, not the spaces", "Measures one centimetre more than the line."),
    "M_LEN_UNIT": ("Picks the wrong unit", "Uses metres for small things or centimetres for big ones."),
}

H = list(range(1, 13))
WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
MONTHS = "January February March April May June July August September October November December".split()


def _say(h: int, m: int) -> str:
    return f"{h} o'clock" if m == 0 else f"half past {h}"


def _clock(h: int, m: int, tag: str | None = None) -> Fig:
    return {"draw": "clock", "h": h, "m": m, **({"tag": tag} if tag else {})}


def g1_days(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        if rng.random() < 0.2:
            return make(
                "G1.TIME.DAYS_IN_WEEK", rung,
                rng.choice(["How many days are there in a week?", "How many days make one whole week?"]), [],
                [num("ans", 7, {"M_TIME_SCHOOL_WEEK": 5})],
            )  # fmt: skip
        i, before = rng.randrange(7), rng.random() < 0.5
        ans, back = (WEEK[i - 1], WEEK[(i + 1) % 7]) if before else (WEEK[(i + 1) % 7], WEEK[i - 1])
        word = rng.choice(["", "just "]) + ("before" if before else "after")
        return make(
            "G1.TIME.DAY_" + ("BEFORE" if before else "AFTER"), rung, f"Which day comes {word} {WEEK[i]}?", [],
            [tick("ans", ans, {"M_TIME_ORDER_BACK": back}, [WEEK[(i + 3) % 7]], rng)],
            i=i,
        )  # fmt: skip
    if level == "Medium":
        i, after = rng.randrange(12), rng.random() < 0.6
        ans, back = (MONTHS[(i + 1) % 12], MONTHS[i - 1]) if after else (MONTHS[i - 1], MONTHS[(i + 1) % 12])
        return make(
            "G1.TIME.MONTH_NEXT", rung, f"Which month comes {'after' if after else 'before'} {MONTHS[i]}?", [],
            [tick("ans", ans, {"M_TIME_ORDER_BACK": back}, [MONTHS[(i + 5) % 12]], rng)],
            i=i, after=after,
        )  # fmt: skip
    if level == "Hard":
        i, k = rng.randrange(7), rng.choice([2, 3, 4])
        return make(
            "G1.TIME.DAYS_ON", rung, f"Today is {WEEK[i]}. What day will it be in {k} days?", [],
            [tick("ans", WEEK[(i + k) % 7], {"M_TIME_ORDER_BACK": WEEK[(i - k) % 7]}, [WEEK[(i + k + 1) % 7]], rng)],
            i=i, k=k,
        )  # fmt: skip
    i = rng.randrange(7)
    k = rng.random()
    if k < 0.3:
        # two days on, back to today
        return make(
            "G1.TIME.DAY_AFTER_TOMORROW", rung,
            f"The day after tomorrow is {WEEK[i]}. What day is today? Tell how you know.", [],
            [tick("ans", WEEK[i - 2], {"M_TIME_ORDER_BACK": WEEK[i - 1]}, [WEEK[(i + 2) % 7]], rng),
             written("why", f"Tomorrow is {WEEK[i - 1]}, so today is {WEEK[i - 2]}.", "why")],
            i=i,
        )  # fmt: skip
    if k < 0.65:
        # the same reasoning the other way round: from tomorrow back to yesterday
        return make(
            "G1.TIME.TOMORROW_YESTERDAY", rung,
            f"Tomorrow is {WEEK[i]}. What day was yesterday? Tell how you know.", [],
            [tick("ans", WEEK[i - 2], {"M_TIME_ORDER_BACK": WEEK[i - 1]}, [WEEK[(i + 1) % 7]], rng),
             written("why", f"Today is {WEEK[i - 1]}, so yesterday was {WEEK[i - 2]}.", "why")],
            i=i,
        )  # fmt: skip
    return make(
        "G1.TIME.YESTERDAY_TOMORROW", rung,
        f"Yesterday was {WEEK[i]}. What day is tomorrow? Tell how you know.", [],
        [tick("ans", WEEK[(i + 2) % 7], {"M_TIME_ORDER_BACK": WEEK[(i + 1) % 7]}, [WEEK[i - 1]], rng),
         written("why", f"Today is {WEEK[(i + 1) % 7]}, so tomorrow is {WEEK[(i + 2) % 7]}.", "why")],
        i=i,
    )  # fmt: skip


def g1_clock(rng: random.Random, rung: str, level: str) -> Item:
    h = rng.choice(H)
    if level in ("Easy", "Medium"):
        m = 0 if level == "Easy" else 30
        swap = f"{rng.choice([x for x in H if x != h])} o'clock" if m == 0 else f"{h % 12 + 1} o'clock"
        wrong = {"M_TIME_HANDS_SWAP": swap} if m == 0 else {"M_TIME_HALF_NEXT": f"half past {h % 12 + 1}"}
        return make(
            "G1.TIME.READ_" + ("HOUR" if m == 0 else "HALF"), rung,
            rng.choice(["What time does the clock show?", "Look at the hands. What time is it on this clock?"]),
            [_clock(h, m)], [tick("ans", _say(h, m), wrong, [_say(h, 30 - m)], rng)], h=h, m=m,
        )  # fmt: skip
    if level == "Hard":
        m = rng.choice([0, 30])
        others = (
            [(h % 12 + 1, m), (h, 30 - m)]
            if m == 30
            else [(h, 30), (rng.choice([x for x in H if x != h]), 0)]
        )
        opts = [(h, m), *others]
        rng.shuffle(opts)
        right = "ABC"[opts.index((h, m))]
        trap = "ABC"[opts.index(others[0])]
        code = "M_TIME_HALF_NEXT" if m == 30 else "M_TIME_HANDS_SWAP"
        return make(
            "G1.TIME.WHICH_CLOCK", rung, f"Which clock shows {_say(h, m)}?",
            [_clock(a, b, "ABC"[i]) for i, (a, b) in enumerate(opts)],
            [tick("ans", right, {code: trap}, ["A", "B", "C"], rng)], h=h, m=m,
        )  # fmt: skip
    m = rng.choice([0, 30])
    later = h % 12 + 1
    return make(
        "G1.TIME.HOUR_LATER", rung, "The clock shows when Riya starts painting. She paints for one hour. What time does she finish?",
        [_clock(h, m)],
        [tick("ans", _say(later, m), {"M_TIME_ORDER_BACK": _say(h - 1 or 12, m)}, [_say(h, m)], rng)],
        h=h, m=m,
    )  # fmt: skip


PARTS = {
    "morning": [
        "eat breakfast", "wake up", "brush teeth after waking", "go to school", "see the sun rise",
        "say good morning",
    ],
    "afternoon": ["eat lunch", "come home from school", "play outside after school"],
    "evening": ["eat dinner", "go to bed", "watch the sunset", "see the moon come out", "put on night clothes"],
}  # fmt: skip


def g1_daypart(rng: random.Random, rung: str, level: str) -> Item:
    if level in ("Easy", "Medium"):
        part = rng.choice(["morning", "evening"] if level == "Easy" else list(PARTS))
        act = rng.choice(PARTS[part])
        other = {"morning": "evening", "evening": "morning", "afternoon": "evening"}[part]
        # Medium has its own stems, so none of its questions is one of Easy's (a question is drawn once, on any level)
        stems = {
            "Easy": [f"When do you usually {act}?", f"At what time of day do most children {act}?"],
            "Medium": [f"Which part of the day is it when you {act}?", f"Is it morning, afternoon or evening when children {act}?"],
        }[level]  # fmt: skip
        return make(
            "G1.TIME.DAYPART", rung, rng.choice(stems), [],
            [tick("ans", part, {"M_TIME_DAYPART": other}, list(PARTS), rng)], act=act,
        )  # fmt: skip
    seq = [
        "wake up",
        "eat breakfast",
        "go to school",
        "eat lunch",
        "come home from school",
        "eat dinner",
        "go to bed",
    ]
    if level == "Hard":
        a, b = sorted(rng.sample(range(len(seq)), 2))
        first = rng.random() < 0.5
        x, y = (seq[a], seq[b]) if first else (seq[b], seq[a])
        return make(
            "G1.TIME.WHICH_FIRST", rung, f"Which happens first in a school day: {x} or {y}?", [],
            [tick("ans", seq[a], {"M_TIME_DAYPART": seq[b]}, [], rng)], a=a, b=b,
        )  # fmt: skip
    idx = sorted(rng.sample(range(len(seq)), 3))
    shown = idx[:]
    while shown == idx:
        rng.shuffle(shown)
    letters = {seq[i]: "ABC"[k] for k, i in enumerate(shown)}
    order = "".join(letters[seq[i]] for i in idx)
    return make(
        "G1.TIME.ORDER_DAY", rung,
        "Put these in order, first to last. Write the letters. " + "; ".join(f"{letters[seq[i]]}: {seq[i]}" for i in shown),
        [], [written("ans", f"{order}", "order")], idx=idx, shown=shown,
    )  # fmt: skip


LENGTH = dict(zip(MONTHS, [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31], strict=True))


def _month(rng: random.Random) -> Fig:
    m = rng.choice(MONTHS)
    return {"draw": "calendar", "month": m, "first": rng.randrange(7), "days": LENGTH[m]}


def _nth(d: int) -> str:
    """The date as it is said: 1st, 2nd, 3rd, 4th ... 21st, 22nd, 23rd."""
    end = "th" if 10 <= d % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(d % 10, "th")
    return f"{d}{end}"


def g1_calendar(rng: random.Random, rung: str, level: str) -> Item:
    cal = _month(rng)
    first, days = int(cal["first"]), int(cal["days"])
    if level == "Easy":
        d = rng.randint(1, days)
        k = (first + d - 1) % 7
        return make(
            "G1.CAL.DAY_OF_DATE", rung, f"Look at the calendar. What day is the {_nth(d)}?", [cal],
            [tick("ans", WEEK[k], {"M_CAL_COLUMN": WEEK[(k + 1) % 7]}, [WEEK[k - 1]], rng)], d=d, **cal,
        )  # fmt: skip
    if level == "Medium":
        k = rng.randrange(7)
        d = (k - first) % 7 + 1
        return make(
            "G1.CAL.FIRST_DAY", rung, f"Look at the calendar. What is the date of the first {WEEK[k]}?", [cal],
            [num("ans", d, {"M_CAL_COLUMN": d + 1 if d < 7 else d - 1})], k=k, **cal,
        )  # fmt: skip
    if level == "Hard":
        k = rng.randrange(7)
        n = sum(1 for d in range(1, days + 1) if (first + d - 1) % 7 == k)
        return make(
            "G1.CAL.HOW_MANY", rung, f"Look at the calendar. How many {WEEK[k]}s are there in {cal['month']}?", [cal],
            [num("ans", n, {"M_COUNT_ONE_OFF": n - 1})], k=k, **cal,
        )  # fmt: skip
    d = rng.randint(1, days - 7)
    return make(
        "G1.CAL.WEEK_LATER", rung, f"Asha's party is one week after the {_nth(d)}. Use the calendar. What date is the party?",
        [cal], [num("ans", d + 7, {"M_CAL_NEXT_DAY": d + 1})], d=d, **cal,
    )  # fmt: skip


KINDS = ["circle", "square", "triangle", "star"]
NAMES = ["Ravi", "Asha", "Meena", "Kabir", "Zoya", "Arjun"]


def g1_tally(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        kind, n = rng.choice(KINDS), rng.randint(3, 9)
        return make(
            "G1.DATA.COUNT_PICTURES", rung, f"Count the {kind}s. How many are there?",
            [{"draw": "shapes", "items": [[kind, 0]] * n}], [num("ans", n, {"M_COUNT_ONE_OFF": n + 1})], n=n,
        )  # fmt: skip
    if level == "Medium":
        if rng.random() < 0.4:
            # how five is shown: four marks up, the fifth across them; a child who thinks five upright marks make
            # five says 5
            who, kind = rng.choice(NAMES), rng.choice(KINDS)
            return make(
                "G1.DATA.GATE", rung,
                f"{who} is counting {kind}s with tally marks. How many marks go straight up before {who} draws"
                " the line across them?",
                [], [num("ans", 4, {"M_TALLY_NO_GATE": 5})], who=who, kind=kind,
            )  # fmt: skip
        n = rng.randint(6, 19)
        return make(
            "G1.DATA.READ_TALLY", rung, "What number do these tally marks show?",
            [{"draw": "tally", "n": n}], [num("ans", n, {"M_TALLY_CROSS_EXTRA": n + n // 5})], n=n,
        )  # fmt: skip
    if level == "Hard":
        n = rng.randint(5, 9)
        opts = [n, n + 1, n - 1]
        rng.shuffle(opts)
        return make(
            "G1.DATA.WHICH_TALLY", rung, f"Which tally shows {n}?",
            [{"draw": "tally", "n": x, "tag": "ABC"[i]} for i, x in enumerate(opts)],
            [tick("ans", "ABC"[opts.index(n)], {"M_COUNT_ONE_OFF": "ABC"[opts.index(n - 1)]}, ["A", "B", "C"], rng)],
            n=n, opts=opts,
        )  # fmt: skip
    n = rng.randint(6, 12)
    shown = n - rng.choice([1, 2]) if rng.random() < 0.7 else n
    right = "yes" if shown == n else "no"
    return make(
        "G1.DATA.CHECK_TALLY", rung, f"Ravi counted {n} balls and made this tally. Is it right? Tell how you know.",
        [{"draw": "tally", "n": shown}],
        [tick("ans", right, {"M_COUNT_ONE_OFF": "no" if right == "yes" else "yes"}, ["yes", "no"], rng),
         written("why", f"The tally shows {shown}; {n} needs {n // 5} gate{'s' if n // 5 > 1 else ''} and {n % 5} more.", "why")],
        n=n, shown=shown,
    )  # fmt: skip


def _carroll(rng: random.Random, kind: str) -> tuple[Fig, list[list[list[Any]]]]:
    """Random shapes sorted into kind / not kind across shaded / not shaded; returns the picture and its four cells."""
    cells: list[list[list[Any]]] = [[], [], [], []]
    for _ in range(rng.randint(6, 10)):
        k, sh = rng.choice(KINDS), rng.random() < 0.5
        cells[(0 if sh else 2) + (0 if k == kind else 1)].append([k, int(sh)])
    pic = {"draw": "carroll", "cols": [kind, f"not {kind}"], "rows": ["shaded", "not shaded"], "cells": cells}
    return pic, cells


def g1_carroll(rng: random.Random, rung: str, level: str) -> Item:
    kind = rng.choice(KINDS)
    if level == "Easy":
        k, sh = rng.choice(KINDS), rng.random() < 0.5
        box = (0 if sh else 2) + (0 if k == kind else 1)
        names = ["top left", "top right", "bottom left", "bottom right"]
        trap = names[box ^ 2]  # right shape column, wrong row: sorted by one feature only
        empty: Fig = {
            "draw": "carroll",
            "cols": [kind, f"not {kind}"],
            "rows": ["shaded", "not shaded"],
            "cells": [[], [], [], []],
        }
        return make(
            "G1.DATA.CARROLL_WHERE", rung,
            f"Where does a {'shaded' if sh else 'white'} {k} go in this Carroll diagram?", [empty],
            [tick("ans", names[box], {"M_CARROLL_ONE_FEATURE": trap}, names, rng)], k=k, sh=sh, kind=kind,
        )  # fmt: skip
    pic, cells = _carroll(rng, kind)
    if level == "Medium":
        return make(
            "G1.DATA.CARROLL_COUNT", rung, f"How many shaded {kind}s are there?", [pic],
            [num("ans", len(cells[0]), {"M_CARROLL_ONE_FEATURE": len(cells[0]) + len(cells[2])})], cells=cells,
        )  # fmt: skip
    if level == "Hard":
        return make(
            "G1.DATA.CARROLL_NOT", rung, f"How many shapes are not {kind}s?", [pic],
            [num("ans", len(cells[1]) + len(cells[3]), {"M_CARROLL_ONE_FEATURE": len(cells[1])})], cells=cells,
        )  # fmt: skip
    k = rng.choice([x for x in KINDS if x != kind])
    wrong_cell = rng.choice([0, 2])
    cells[wrong_cell].append([k, int(wrong_cell == 0)])
    return make(
        "G1.DATA.CARROLL_MISTAKE", rung,
        "One shape is in the wrong place. Which shape is it, and where should it go?", [pic],
        [written("ans", f"The {'shaded' if wrong_cell == 0 else 'white'} {k}: it goes under 'not {kind}'.", "answer")],
        cells=cells,
    )  # fmt: skip


FRUIT = ["Apples", "Bananas", "Mangoes", "Grapes", "Oranges"]


def g1_table(rng: random.Random, rung: str, level: str) -> Item:
    names = rng.sample(FRUIT, 3)
    counts = rng.sample(range(1, 9), 3)
    pic = {
        "draw": "pictogram",
        "rows": [[n, rng.choice(KINDS), c] for n, c in zip(names, counts, strict=True)],
    }
    big, small = names[counts.index(max(counts))], names[counts.index(min(counts))]
    if level == "Easy":
        i = rng.randrange(3)
        return make(
            "G1.DATA.TABLE_READ", rung, f"Each shape stands for one child. How many children like {names[i].lower()}?",
            [pic], [num("ans", counts[i], {"M_COUNT_ONE_OFF": counts[i] + 1})], counts=counts, names=names,
        )  # fmt: skip
    if level == "Medium":
        most = rng.random() < 0.5
        return make(
            "G1.DATA.TABLE_MOST", rung, f"Which fruit do the {'most' if most else 'fewest'} children like?", [pic],
            [tick("ans", big if most else small, {"M_DATA_MOST_LEAST": small if most else big}, names, rng)],
            counts=counts, names=names, most=most,
        )  # fmt: skip
    if level == "Hard":
        return make(
            "G1.DATA.TABLE_MORE", rung, f"How many more children like {big.lower()} than {small.lower()}?", [pic],
            [num("ans", max(counts) - min(counts), {"M_DATA_ADDS": max(counts) + min(counts)})],
            counts=counts, names=names,
        )  # fmt: skip
    lo = names[counts.index(min(counts))]
    return make(
        "G1.DATA.TABLE_CATCH_UP", rung,
        f"How many children are there in all? How many more must choose {lo.lower()} so it has as many as {big.lower()}?",
        [pic],
        [num("all", sum(counts), {"M_COUNT_ONE_OFF": sum(counts) - 1}, "children in all"),
         num("more", max(counts) - min(counts), {"M_DATA_ADDS": max(counts) + min(counts)}, "more")],
        counts=counts, names=names,
    )  # fmt: skip
