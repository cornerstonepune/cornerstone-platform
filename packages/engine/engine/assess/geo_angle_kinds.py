"""Angle questions, G3 (ADR 0244): compare, name acute / right / obtuse, estimate in degrees."""

import random
from typing import Any

from engine.assess.geo_items import TURNS, Fig, make, num, tick, written
from engine.assess.items import Item, Response

# ---------------------------------------------------------------------------------------- angles (G3, new unit)


# who turns, or who says something, in a question: the same skill asked of another child is another question
NAMES = ["Sal", "Mira", "Arjun", "Zoya", "Kabir", "Isha"]


def _ang(deg: int, **kw: Any) -> Fig:
    return {"draw": "angle", "deg": deg, **kw}


def _ang_name(d: int) -> str:
    return "acute" if d < 90 else ("right" if d == 90 else "obtuse")


def g3_angle_compare(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        a, b = sorted(rng.sample(range(20, 171, 10), 2))
        if b - a < 30:
            raise RuntimeError("too close to see: draw again")
        big_first = rng.random() < 0.5
        degs = (b, a) if big_first else (a, b)
        # the smaller angle gets the longer arms, so arms alone point to the wrong one
        arms = [(40, 40) if d == b else (80, 80) for d in degs]
        figs = [
            _ang(d, arms=ar, turn=rng.choice(TURNS[:3]), tag=t)
            for d, ar, t in zip(degs, arms, "AB", strict=True)
        ]
        ans = "A" if big_first else "B"
        return make(
            "G3.ANG.GREATER",
            rung,
            "Which angle is greater?",
            figs,
            [tick("ans", ans, {"M_ANG_ARM_LENGTH": "B" if ans == "A" else "A"}, [], rng)],
            degs=list(degs),
        )
    if level == "Medium":
        degs = sorted(rng.sample(range(20, 171, 15), 5))
        i = rng.randrange(4)
        degs[i], degs[i + 1] = degs[i + 1], degs[i]
        figs = [
            _ang(d, turn=0, arms=(rng.choice([45, 60, 75]),) * 2, tag=t, size=70)
            for d, t in zip(degs, "ABCDE", strict=True)
        ]
        return make(
            "G3.ANG.OUT_OF_ORDER",
            rung,
            "These should go from smallest to greatest. Which angle is in the wrong place? (Pick the first one out of order.)",
            figs,
            [tick("ans", "ABCDE"[i], {}, list("ABCDE"), rng)],
            degs=degs,
        )
    if level == "Hard":
        degs = rng.sample(range(20, 171, 10), 4)
        figs = [
            _ang(d, turn=rng.choice(TURNS), arms=(rng.choice([40, 60, 80]),) * 2, tag=t, size=75)
            for d, t in zip(degs, "ABCD", strict=True)
        ]
        small, big = "ABCD"[degs.index(min(degs))], "ABCD"[degs.index(max(degs))]
        return make(
            "G3.ANG.SMALL_BIG",
            rung,
            "Which angle is the smallest, and which is the greatest?",
            figs,
            [
                tick("small", small, {}, list("ABCD"), rng, "smallest"),
                tick("big", big, {}, list("ABCD"), rng, "greatest"),
            ],
            degs=degs,
        )
    # the smaller angle always has the longer arms, so the arms alone point to the wrong one
    small, big = rng.choice([30, 40, 50, 60]), rng.choice([75, 90, 110, 130])
    who = rng.choice(NAMES)
    stem = rng.choice(
        [
            "Explain how you would compare the sizes of two angles.",
            f"{who} says angle A is greater because its arms are longer. Is {who} right? Explain how you know.",
        ]
    )
    return make(
        "G3.ANG.HOW_COMPARE",
        rung,
        stem,
        [_ang(small, arms=(80, 80), tag="A", size=70), _ang(big, arms=(35, 35), tag="B", size=70)],
        [
            written(
                "why",
                "Compare the turn between the arms (lay one over the other, or against a right angle), not the arms' length:"
                " angle B is greater.",
            )
        ],
        degs=[small, big],
    )


def g3_angle_name(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        d = rng.choice([20, 35, 45, 60, 75, 90, 90, 110, 130, 150, 165])
        n = _ang_name(d)
        wrong = (
            {"M_ANG_ACUTE_OBTUSE": "obtuse" if n == "acute" else "acute"}
            if n != "right"
            else {"M_ANG_RIGHT_NAME": rng.choice(["acute", "obtuse"])}
        )
        return make(
            "G3.ANG.NAME",
            rung,
            "Is this angle acute, right or obtuse?",
            [_ang(d, turn=rng.choice(TURNS), arms=(rng.choice([45, 60, 80]),) * 2)],
            [tick("ans", n, wrong, ["acute", "right", "obtuse"], rng)],
            deg=d,
        )
    if level == "Medium":
        d = rng.choice([d for d in range(5, 180, 1) if d != 90])
        n = _ang_name(d)
        return make(
            "G3.ANG.NAME_DEG",
            rung,
            f"An angle of {d} degrees is acute, right or obtuse?",
            [],
            [tick("ans", n, {"M_ANG_ACUTE_OBTUSE": "obtuse" if n == "acute" else "acute"}, ["right"], rng)],
            deg=d,
        )
    if level == "Hard":
        degs = rng.sample([20, 35, 50, 70, 85, 95, 110, 125, 140, 160, 90], 6)
        n = sum(d > 90 for d in degs)
        figs = [
            _ang(d, turn=rng.choice(TURNS), arms=(50, 50), tag=t, size=60)
            for d, t in zip(degs, "ABCDEF", strict=True)
        ]
        return make(
            "G3.ANG.HOW_MANY_OBTUSE",
            rung,
            "How many of these angles are obtuse?",
            figs,
            [num("ans", n, {"M_ANG_ACUTE_OBTUSE": 6 - n - sum(d == 90 for d in degs)})],
            degs=degs,
        )
    who = rng.choice(NAMES)
    if rng.random() < 0.5:
        k = rng.choice([1, 2, 3, 4])
        return make(
            "G3.ANG.QUARTERS",
            rung,
            f"{who} makes {k} quarter turns. How many degrees has {who} turned?",
            [],
            [num("ans", 90 * k, {"M_ANG_TURN_COUNT": 90 * (k + 1)}, "degrees")],
            k=k,
        )
    d = rng.choice([90, 180, 270])
    return make(
        "G3.ANG.TURNS",
        rung,
        f"{who} turns {d} degrees. How many right angles is that? How many more degrees must {who} turn to face the start again?",
        [],
        [
            num("rights", d // 90, {"M_ANG_TURN_COUNT": d // 90 + 1}, "right angles"),
            num("more", 360 - d, {"M_ANG_TURN_LEFT": d}, "more degrees"),
        ],
        deg=d,
    )


def g3_angle_degrees(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        # one fact of turns and degrees, asked one way or the other; a wrong count is one right angle too few or many
        what, n = rng.choice(
            [
                ("a right angle (a quarter turn)", 90),
                ("a half turn (a straight line)", 180),
                ("a full turn", 360),
                ("a three-quarter turn", 270),
                ("two right angles", 180),
                ("three right angles", 270),
                ("four right angles", 360),
            ]
        )
        if rng.random() < 0.3:
            # the same fact on a clock face: the minute hand turns clockwise from one quarter to another
            a, b = rng.sample([12, 3, 6, 9], 2)
            n = ((b % 12 - a % 12) % 12) // 3 * 90
            return make(
                "G3.ANG.CLOCK_TURN",
                rung,
                f"A clock's minute hand turns clockwise from {a} to {b}. How many degrees does it turn?",
                [],
                [num("ans", n, {"M_ANG_TURN_COUNT": n + 90}, "degrees")],
                start=a,
                end=b,
            )
        if rng.random() < 0.5:
            return make(
                "G3.ANG.FACT",
                rung,
                f"How many degrees are there in {what}?",
                [],
                [num("ans", n, {"M_ANG_TURN_COUNT": n + 90}, "degrees")],
                what=what,
            )
        k = n // 90
        return make(
            "G3.ANG.FACT_RIGHTS",
            rung,
            f"How many right angles make {n} degrees?",
            [],
            [num("ans", k, {"M_ANG_TURN_COUNT": k + 1}, "right angles")],
            deg=n,
        )
    if level == "Medium":
        d = rng.choice([d for d in range(20, 171, 5) if abs(d - 90) >= 15])
        ans = "less" if d < 90 else "more"
        return make(
            "G3.ANG.VS_RIGHT",
            rung,
            "Is this angle more or less than 90 degrees?",
            [_ang(d, turn=rng.choice(TURNS), arms=(60, 60))],
            [tick("ans", ans, {"M_ANG_ACUTE_OBTUSE": "more" if ans == "less" else "less"}, [], rng)],
            deg=d,
        )
    if level == "Hard":
        d = rng.choice([15, 30, 45, 60, 95, 110, 135, 160, 170])
        far = d + 65 if d < 90 else d - 65
        right, wrong = str(d), str(far)
        return make(
            "G3.ANG.BEST_ESTIMATE",
            rung,
            f"Choose the best estimate for this angle: {min(d, far)} or {max(d, far)} degrees.",
            [_ang(d, turn=rng.choice(TURNS), arms=(60, 60))],
            [tick("ans", right, {"M_ANG_ESTIMATE_SIDE": wrong}, [], rng)],
            deg=d,
        )
    d = rng.choice(range(25, 171, 5))
    return make(
        "G3.ANG.ESTIMATE",
        rung,
        "Estimate the size of this angle in degrees.",
        [_ang(d, turn=rng.choice(TURNS), arms=(70, 70))],
        [
            Response(
                "ans",
                "digits",
                str(d),
                cells=3,
                label="degrees",
                tolerance=15,
                misconceptions={"M_ANG_ESTIMATE_SIDE": 180 - d} if abs(180 - 2 * d) > 40 else {},
            )
        ],
        deg=d,
    )
