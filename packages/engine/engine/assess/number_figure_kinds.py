"""Odd and even (G3) and pattern (G2) questions (ADR 0244), printed in the "figure" format."""

import random

from engine.assess.geo_items import make, num, tick, written
from engine.assess.items import Item

# ------------------------------------------------------------------------------------------ odd and even (G3)


def _odd(n: int) -> bool:
    return n % 2 == 1


def _first_trap(rng: random.Random, odd_wanted: bool, digits: int = 3) -> int:
    """A number whose ones digit says one thing and whose first digit says the other."""
    lo = 10 ** (digits - 1)
    while True:
        n = rng.randrange(lo, lo * 10)
        if _odd(n) != odd_wanted and _odd(int(str(n)[0])) == odd_wanted:
            return n


def g3_odd_even_digit(rng: random.Random, rung: str, level: str) -> Item:
    digits = {"Easy": 3, "Medium": 3, "Hard": 4, "Advance": 3}[level]
    if level in ("Easy", "Hard"):
        want_odd = rng.random() < 0.5
        lo = 10 ** (digits - 1)
        right = rng.randrange(lo, lo * 10)
        while _odd(right) != want_odd:
            right = rng.randrange(lo, lo * 10)
        trap = _first_trap(rng, want_odd, digits)
        others: list[int] = []
        while len(others) < 2:
            n = rng.randrange(lo, lo * 10)
            if _odd(n) != want_odd and n not in (trap, right):
                others.append(n)
        word = "odd" if want_odd else "even"
        return make(
            f"G3.OE.WHICH{digits}",
            rung,
            f"Which of these numbers is {word}?",
            [],
            [tick("ans", str(right), {"M_OE_FIRST_DIGIT": str(trap)}, [str(o) for o in others], rng)],
        )
    if level == "Medium":
        nums = [rng.randrange(10, 1000) for _ in range(8)]
        n = sum(_odd(x) for x in nums)
        by_first = sum(_odd(int(str(x)[0])) for x in nums)
        return make(
            "G3.OE.HOW_MANY",
            rung,
            "How many of these numbers are odd?  " + ",  ".join(map(str, nums)),
            [],
            [num("ans", n, {"M_OE_FIRST_DIGIT": by_first})],
            nums=nums,
        )
    ds = rng.sample(range(1, 10), 3)
    if not any(_odd(d) for d in ds):
        raise RuntimeError("no odd digit to end with: draw again")
    big = int("".join(map(str, sorted(ds, reverse=True))))
    odd_last = min(d for d in ds if _odd(d))
    rest = sorted([d for d in ds if d != odd_last] if ds.count(odd_last) == 1 else ds[:2], reverse=True)
    ans = int("".join(map(str, rest)) + str(odd_last))
    return make(
        "G3.OE.LARGEST_ODD",
        rung,
        f"Use each digit card once: {ds[0]}  {ds[1]}  {ds[2]}. Make the largest odd number.",
        [],
        [num("ans", ans, {"M_OE_LARGEST_ODD": big} if not _odd(big) else {})],
        digits=ds,
    )


def g3_odd_even_rules(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        a, b = rng.randrange(3, 60), rng.randrange(3, 60)
        s = a + b
        return make(
            "G3.OE.SUM",
            rung,
            f"{a} + {b} = ___. Is the answer odd or even?",
            [],
            [
                num("sum", s, label="answer"),
                tick(
                    "oe",
                    "odd" if _odd(s) else "even",
                    {"M_OE_RULE_SWAP": "even" if _odd(s) else "odd"},
                    [],
                    rng,
                ),
            ],
        )
    if level == "Medium":
        x, y = rng.choice([("odd", "odd"), ("odd", "even"), ("even", "even"), ("even", "odd")])
        ans = "even" if x == y else "odd"  # the same for a sum and a difference
        op = rng.choice(["+", "−"])
        code = "M_OE_ODD_PLUS_ODD" if (x, y, op) == ("odd", "odd", "+") else "M_OE_RULE_SWAP"
        stem = rng.choice(
            [
                f"Complete: an {x} number {op} an {y} number is always ___.",
                f"Without working it out: is an {x} number {op} an {y} number odd or even?",
                f"Pick any {x} number and any {y} number. Is the {'sum' if op == '+' else 'difference'} odd or even?",
            ]
        )
        return make(
            "G3.OE.RULE",
            rung,
            stem,
            [],
            [tick("ans", ans, {code: "odd" if ans == "even" else "even"}, [], rng)],
            pair=[x, y],
        )
    if level == "Hard":
        k = rng.random()
        if k < 0.35:
            x, y, op = rng.choice(
                [("odd", "odd", "−"), ("even", "odd", "−"), ("odd", "even", "−"), ("even", "even", "−")]
            )
            truth = "even" if x == y else "odd"
            claim = rng.choice(["odd", "even"])
            return make(
                "G3.OE.SUB_TF",
                rung,
                f"True or false: {x} {op} {y} = {claim}",
                [],
                [
                    tick(
                        "ans",
                        "true" if claim == truth else "false",
                        {"M_OE_RULE_SWAP": "false" if claim == truth else "true"},
                        [],
                        rng,
                    )
                ],
                claim=[x, y, claim],
            )
        if k < 0.7:
            a, b = rng.randrange(100, 1000), rng.randrange(10, 100)
            s = a + b
            return make(
                "G3.OE.NO_ADD",
                rung,
                f"Without adding, is {a} + {b} odd or even?",
                [],
                [
                    tick(
                        "ans",
                        "odd" if _odd(s) else "even",
                        {"M_OE_RULE_SWAP": "even" if _odd(s) else "odd"},
                        [],
                        rng,
                    )
                ],
            )
        evens = [rng.randrange(2, 20, 2) for _ in range(3)]
        odd_total = rng.randrange(11, 40, 2)  # an odd total two odd numbers can never make
        good = [
            f"The sum of three even numbers is {sum(evens)}.",
            f"The sum of two odd numbers is {rng.randrange(6, 40, 2)}.",
        ]
        bad = rng.choice(
            [
                f"The sum of three odd numbers is {rng.randrange(10, 40, 2)}.",
                f"The sum of two odd numbers is {odd_total}.",
            ]
        )
        opts = good + [bad]
        rng.shuffle(opts)
        tags = "abc"
        stmts = "  ".join(f"{t}) {o}" for t, o in zip(tags, opts, strict=True))
        return make(
            "G3.OE.WRONG_ONE",
            rung,
            f"Which statement must be wrong?  {stmts}",
            [],
            [tick("ans", tags[opts.index(bad)], {}, list(tags), rng)],
            statements=opts,
        )
    q = rng.random()
    if q < 0.4:
        what, truth = rng.choice(
            [
                ("The sum of three odd numbers is even.", "never"),
                ("The sum of two even numbers is even.", "always"),
                ("The sum of an odd and an even number is even.", "never"),
                ("The sum of three numbers is odd.", "sometimes"),
            ]
        )
        return make(
            "G3.OE.ASN",
            rung,
            f"Always, sometimes or never true? {what} Explain.",
            [],
            [
                tick(
                    "ans",
                    truth,
                    {"M_OE_ODD_PLUS_ODD": "always"} if truth == "never" else {},
                    ["always", "sometimes", "never"],
                    rng,
                ),
                written("why", f"{truth}: explains with pairs left over, or with examples and the rule."),
            ],
            claim=what,
        )
    if q < 0.75:
        t = rng.randrange(21, 61, 2)
        return make(
            "G3.OE.LEROY",
            rung,
            f'Leroy says, "I add two odd numbers and one even number and get {t}." Explain why he cannot be correct.',
            [],
            [
                written(
                    "why",
                    "odd + odd = even, even + even = even, so the total must be even; it cannot be odd.",
                )
            ],
            total=t,
        )
    k = rng.choice([3, 4, 5])
    return make(
        "G3.OE.TEST",
        rung,
        f"Is the sum of {k} even numbers always even? Give two examples and explain.",
        [],
        [
            tick("yn", "yes", {"M_OE_RULE_SWAP": "no"}, ["no"], rng),
            written("why", "Yes: each even number is pairs, so the total is pairs; two correct examples."),
        ],
        k=k,
    )


# -------------------------------------------------------------------------------------- patterns (G2, 0486)


def g2_patterns(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        start, add = rng.choice([1, 2, 3, 4, 5]), rng.choice([1, 2, 3])
        nxt = start + add * 3
        return make(
            "G2.PAT.GROW",
            rung,
            rng.choice(
                [
                    "How many squares come next?",
                    "The pattern keeps growing. How many squares in the next picture?",
                ]
            ),
            [{"draw": "growing", "start": start, "add": add}],
            [num("ans", nxt, {"M_PAT_STEP_OFF": nxt + 1, "M_PAT_STEP_FOR_TERM": add})],
            start=start,
            add=add,
        )
    if level == "Medium":
        d = rng.choice([1, 2, 3, 5, 10])
        down = rng.random() < 0.5
        s = rng.randrange(1, 50) + (4 * d if down else 0)
        terms = [s - i * d if down else s + i * d for i in range(4)]
        gap = rng.randrange(1, 4)
        shown = ", ".join("____" if i == gap else str(t) for i, t in enumerate(terms))
        wrong = {"M_PAT_STEP_OFF": terms[gap] + (1 if not down else -1)}
        if down:
            wrong["M_PAT_DIRECTION"] = terms[gap - 1] + d
        return make(
            "G2.PAT.MISSING",
            rung,
            f"Fill in the blank: {shown}",
            [],
            [num("ans", terms[gap], wrong)],
            terms=terms,
            gap=gap,
        )
    if level == "Hard":
        d = rng.choice([2, 3, 4, 5, 10])
        s = rng.randrange(1, 30)
        t = [s + i * d for i in range(3)]
        return make(
            "G2.PAT.STEP",
            rung,
            f"{t[0]}, {t[1]}, {t[2]}, ____  What comes next, and what is added each time?",
            [],
            [
                num("next", t[2] + d, {"M_PAT_STEP_FOR_TERM": d, "M_PAT_STEP_OFF": t[2] + d + 1}, "next"),
                num("step", d, {"M_PAT_STEP_OFF": d + 1}, "added each time"),
            ],
            start=s,
            step=d,
        )
    a, d = rng.randrange(2, 9), rng.choice([1, 2, 3])
    thing = rng.choice(["houses", "trees", "flowers", "chairs"])
    return make(
        "G2.PAT.SENTENCE",
        rung,
        f"The number of {thing} grows by {d} each time. Complete: {a} + {d} = ____,  {a + d} + {d} = ____",
        [],
        [
            num("first", a + d, {"M_PAT_STEP_OFF": a + d + 1}),
            num("second", a + 2 * d, {"M_PAT_STEP_FOR_TERM": d}),
        ],
        start=a,
        step=d,
        thing=thing,
    )
