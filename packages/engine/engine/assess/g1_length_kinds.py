"""Grade 1 length questions (ADR 0245): longer and shorter, ordering, and measuring lines in whole centimetres."""

import random

from engine.assess.geo_items import make, num, tick, written
from engine.assess.items import Item


def g1_compare(rng: random.Random, rung: str, level: str) -> Item:
    if level in ("Easy", "Medium"):
        n = 2 if level == "Easy" else 3
        ls = rng.sample(range(3, 13), n)
        longer = rng.random() < 0.6 if level == "Easy" else True
        ask = "longer" if level == "Easy" and longer else ("shorter" if level == "Easy" else "longest")
        pick = max(ls) if longer else min(ls)
        other = min(ls) if longer else max(ls)
        L = "ABC"[:n]
        return make(
            "G1.LEN.COMPARE", rung, f"Which line is {ask}?", [{"draw": "lines", "lengths": ls}],
            [tick("ans", L[ls.index(pick)], {"M_LEN_SWAP": L[ls.index(other)]}, list(L), rng)], ls=ls,
        )  # fmt: skip
    if level == "Hard":
        ls = rng.sample(range(2, 15), 3)
        return make(
            "G1.LEN.ORDER", rung,
            f"Three ribbons are {ls[0]} cm, {ls[1]} cm and {ls[2]} cm long. Write them from shortest to longest.", [],
            [written("ans", " , ".join(f"{x} cm" for x in sorted(ls)), "shortest to longest")], ls=ls,
        )  # fmt: skip
    a, b = sorted(rng.sample(range(3, 16), 2), reverse=True)
    return make(
        "G1.LEN.HOW_MUCH_LONGER", rung, f"A pencil is {a} cm long. A crayon is {b} cm long. How much longer is the pencil?",
        [], [num("ans", a - b, {"M_DATA_ADDS": a + b}, "cm")], a=a, b=b,
    )  # fmt: skip


THINGS_CM = [
    "a pencil", "an eraser", "a book", "a spoon", "a leaf", "a crayon", "your hand", "a toothbrush", "a shoe",
    "a paintbrush",
]  # fmt: skip
THINGS_M = [
    "a classroom",
    "a tree",
    "a bus",
    "a playground",
    "a door",
    "a swimming pool",
    "a train",
    "a wall",
]


def g1_measure(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        n = rng.randint(2, 12)
        return make(
            "G1.LEN.MEASURE", rung,
            rng.choice(["How long is the line?", "Use the ruler. How many centimetres long is the line?"]),
            [{"draw": "ruler", "cm": n}],
            [num("ans", n, {"M_LEN_COUNT_MARKS": n + 1}, "cm")], n=n,
        )  # fmt: skip
    if level == "Medium":
        big = rng.random() < 0.5
        thing = rng.choice(THINGS_M if big else THINGS_CM)
        unit, other = ("metres", "centimetres") if big else ("centimetres", "metres")
        return make(
            "G1.LEN.UNIT", rung,
            rng.choice(
                [
                    f"Would you measure {thing} in centimetres or metres?",
                    f"Which unit would you use to measure the length of {thing}: centimetres or metres?",
                ]
            ),
            [],
            [tick("ans", unit, {"M_LEN_UNIT": other}, [], rng)], thing=thing,
        )  # fmt: skip
    if level == "Hard":
        a, b = sorted(rng.sample(range(2, 12), 2), reverse=True)
        return make(
            "G1.LEN.MEASURE_TWO", rung, "Measure both lines. How much longer is the top line?",
            [{"draw": "ruler", "cm": a, "marks": 13}, {"draw": "ruler", "cm": b, "marks": 13}],
            [num("ans", a - b, {"M_DATA_ADDS": a + b, "M_LEN_COUNT_MARKS": a - b + 1}, "cm")], a=a, b=b,
        )  # fmt: skip
    n, s = rng.randint(3, 8), rng.choice([1, 2, 3])
    return make(
        "G1.LEN.START_NOT_ZERO", rung, f"Meena says this line is {n + s} cm long. Is she right? How long is it?",
        [{"draw": "ruler", "cm": n, "start": s}],
        [tick("right", "no", {"M_LEN_COUNT_MARKS": "yes"}, ["yes", "no"], rng),
         num("ans", n, {"M_LEN_COUNT_MARKS": n + s}, "cm")],
        n=n, s=s,
    )  # fmt: skip
