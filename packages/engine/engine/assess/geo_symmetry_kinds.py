"""Symmetry questions, G2 and G3 (ADR 0244): lines of symmetry, reflecting in a mirror line, every line."""

import random

from engine.assess import shape_pictures as S
from engine.assess.geo_items import make, num, tick, written
from engine.assess.items import Item

# ------------------------------------------------------------------------------------------- symmetry (G2, G3)

SYM_SHAPES = [
    "square",
    "rectangle",
    "equilateral_triangle",
    "isosceles_triangle",
    "scalene_triangle",
    "rhombus",
    "parallelogram",
    "kite",
    "regular_pentagon",
    "regular_hexagon",
    "arrow",
    "trapezium",
    "right_triangle",
    "heart",
]


# sides of the shapes that are not regular, where counting sides gives a wrong number of lines of symmetry
SIDES = {
    "irregular_octagon": 8,
    "rhombus": 4,
    "rectangle": 4,
    "kite": 4,
    "isosceles_triangle": 3,
    "trapezium": 4,
    "parallelogram": 4,
}


def _mosaic(rng: random.Random, cols: int, rows: int, sym: str) -> set[tuple[int, int]]:
    """A random pattern with exactly the symmetry asked for, checked by `symmetry_of` (drawn again if it has more)."""
    for _ in range(200):
        seed = {(rng.randrange(cols), rng.randrange(rows)) for _ in range(rng.randint(3, 6))}
        cells = set(seed)
        if sym in ("v", "vh", "all"):
            cells |= {(cols - 1 - c, r) for c, r in cells}
        if sym in ("h", "vh", "all"):
            cells |= {(c, rows - 1 - r) for c, r in cells}
        if sym == "all":
            cells |= {(r, c) for c, r in cells}
            cells |= {(cols - 1 - c, r) for c, r in cells} | {(c, rows - 1 - r) for c, r in cells}
            cells |= {(r, c) for c, r in cells}
        if sym == "d":
            cells |= {(r, c) for c, r in cells}
        want = {"none": 0, "v": 1, "h": 1, "d": 1, "vh": 2, "all": 4}[sym]
        if len(S.symmetry_of(cells, cols, rows)) == want and len(cells) < cols * rows - 2:
            return cells
    raise RuntimeError("no pattern with that symmetry: draw again")


def g2_sym_lines(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        if rng.random() < 0.5:
            sh = rng.choice(SYM_SHAPES)
            yes = S.SHAPE_LINES[sh] > 0
            return make(
                "G2.SYM.YN",
                rung,
                "Does this shape have a line of symmetry?",
                [{"draw": "polygon", "shape": sh, "size": 80}],
                [
                    tick(
                        "ans",
                        "yes" if yes else "no",
                        {"M_SYM_ANY_LINE": "yes"} if not yes else {},
                        ["no"],
                        rng,
                    )
                ],
                shape=sh,
            )
        sh, d = rng.choice(
            [
                ("isosceles_triangle", "vertical"),
                ("heart", "vertical"),
                ("kite", "vertical"),
                ("arrow", "horizontal"),
                ("trapezium", "vertical"),
            ]
        )
        return make(
            "G2.SYM.DIRECTION",
            rung,
            "This shape has one line of symmetry. Is it vertical or horizontal?",
            [{"draw": "polygon", "shape": sh, "size": 80}],
            [tick("ans", d, {"M_SYM_DIRECTION": "horizontal" if d == "vertical" else "vertical"}, [], rng)],
            shape=sh,
        )
    if level == "Medium":
        sh = rng.choice(
            [
                "square",
                "rectangle",
                "equilateral_triangle",
                "rhombus",
                "isosceles_triangle",
                "regular_hexagon",
                "regular_pentagon",
                "kite",
                "heart",
                "arrow",
                "trapezium",
                "semicircle",
                "parallelogram",
                "scalene_triangle",
                "right_triangle",
            ]
        )
        n = S.SHAPE_LINES[sh]
        wrong = {"M_SYM_VERTICAL_ONLY": 1, "M_SYM_RECT_DIAGONAL": 4 if sh in ("rectangle", "rhombus") else -1}
        return make(
            "G2.SYM.COUNT",
            rung,
            rng.choice(
                [
                    "Draw all the lines of symmetry. How many are there?",
                    "Fold this cut-out shape so the two halves match. How many different folds can you find?",
                ]
            ),
            [{"draw": "polygon", "shape": sh, "size": 90}],
            [num("ans", n, wrong, "lines of symmetry")],
            shape=sh,
        )
    if level == "Hard":
        picks = rng.sample(SYM_SHAPES, 4)
        rs = [
            tick(
                f"s{i}",
                "yes" if S.SHAPE_LINES[p] else "no",
                {"M_SYM_ANY_LINE": "yes"} if not S.SHAPE_LINES[p] else {},
                ["no"],
                rng,
                label=t,
            )
            for i, (p, t) in enumerate(zip(picks, "ABCD", strict=True))
        ]
        return make(
            "G2.SYM.WHICH",
            rung,
            "Which of these cut-out shapes have a line of symmetry? Tick yes or no for each.",
            [
                {"draw": "polygon", "shape": p, "tag": t, "size": 70}
                for p, t in zip(picks, "ABCD", strict=True)
            ],
            rs,
            shapes=picks,
        )
    if rng.random() < 0.5:
        sym = rng.choice(["vh", "v", "h"])
        cells = _mosaic(rng, 6, 4, sym)
        n = len(S.symmetry_of(cells, 6, 4))
        return make(
            "G2.SYM.TILE",
            rung,
            "Draw the lines of symmetry on this tile pattern. How many are there?",
            [{"draw": "grid", "cols": 6, "rows": 4, "cells": sorted(cells)}],
            [num("ans", n, {"M_SYM_VERTICAL_ONLY": 1})],
            cells=sorted(cells),
        )
    cells = _mosaic(rng, 6, 4, "none")
    return make(
        "G2.SYM.WHY_NONE",
        rung,
        "This flag has no line of symmetry. Explain why.",
        [{"draw": "grid", "cols": 6, "rows": 4, "cells": sorted(cells)}],
        [
            written(
                "why",
                "Folding it up-down or side to side, the two halves do not match (names a part that moves).",
            )
        ],
        cells=sorted(cells),
    )


def g2_reflect(rng: random.Random, rung: str, level: str) -> Item:
    cols, rows = 10, 6
    mirror_x = 5
    size = {"Easy": (1, 2), "Medium": (3, 4), "Hard": (4, 6), "Advance": (6, 8)}[level]
    cells: set[tuple[int, int]] = set()
    for _ in range(100):
        n = rng.randint(*size)
        cells = {(rng.randrange(1, mirror_x), rng.randrange(1, rows - 1))}
        while len(cells) < n:
            c, r = rng.choice(sorted(cells))
            dc, dr = rng.choice([(1, 0), (-1, 0), (0, 1), (0, -1)])
            if 0 <= c + dc < mirror_x and 0 <= r + dr < rows:
                cells.add((c + dc, r + dr))
        touches = any(c == mirror_x - 1 for c, _ in cells)
        if level in ("Easy", "Advance") or not touches or rng.random() < 0.4:
            break
    if level == "Advance":  # a step shape: a staircase touching the line
        k, low = rng.randint(2, 4), rng.randint(3, rows - 1)
        steps = rng.choice([1, 2])
        cells = {(mirror_x - 1 - i, low - j) for i in range(k) for j in range(min(low + 1, (i + 1) * steps))}
        if rng.random() < 0.5:  # the step away from the line
            cells = {(mirror_x - k + (mirror_x - 1 - c), r) for c, r in cells}
    answer = S.reflect(sorted(cells), {"x": mirror_x})
    return make(
        "G2.SYM.REFLECT",
        rung,
        "Draw the reflection of the shape in the mirror line.",
        [{"draw": "grid", "cols": cols, "rows": rows, "cells": sorted(cells), "mirror": {"x": mirror_x}}],
        [
            written(
                "draw", "Shades exactly the reflected squares: " + ", ".join(f"({c},{r})" for c, r in answer)
            )
        ],
        draw_on=True,
        cells=sorted(cells),
        answer_cells=answer,
    )


def g3_sym_all(rng: random.Random, rung: str, level: str) -> Item:
    if level == "Easy":
        sh = rng.choice(
            [
                "square",
                "isosceles_triangle",
                "rectangle",
                "kite",
                "heart",
                "arrow",
                "trapezium",
                "semicircle",
                "rhombus",
                "equilateral_triangle",
            ]
        )
        n = S.SHAPE_LINES[sh]
        return make(
            "G3.SYM.COUNT",
            rung,
            rng.choice(
                [
                    "Draw all the lines of symmetry. How many are there?",
                    "Draw every line of symmetry on this shape, the diagonals too. How many are there?",
                ]
            ),
            [{"draw": "polygon", "shape": sh, "size": 90}],
            [
                num(
                    "ans",
                    n,
                    {
                        "M_SYM_MISSES_DIAGONAL": 2 if sh == "square" else -1,
                        "M_SYM_RECT_DIAGONAL": 4 if sh == "rectangle" else -1,
                    },
                )
            ],
            shape=sh,
        )
    if level == "Medium":
        if rng.random() < 0.6:
            sh = rng.choice(
                [
                    "equilateral_triangle",
                    "regular_pentagon",
                    "regular_hexagon",
                    "regular_octagon",
                    "irregular_octagon",
                    "rhombus",
                    "rectangle",
                    "kite",
                    "isosceles_triangle",
                    "trapezium",
                    "parallelogram",
                ]
            )
            n = S.SHAPE_LINES[sh]
            # a shape that is not regular: a child who counts its sides gives the number of sides
            wrong = {
                "M_SYM_SIDES_COUNT": SIDES.get(sh, -1),
                "M_SYM_VERTICAL_ONLY": 1,
            }
            return make(
                "G3.SYM.POLYGON",
                rung,
                rng.choice(
                    [
                        "How many lines of symmetry does this shape have?",
                        "In how many ways can you fold this shape so the two halves match exactly?",
                    ]
                ),
                [{"draw": "polygon", "shape": sh, "size": 90}],
                [num("ans", n, wrong)],
                shape=sh,
            )
        sh, line, ok = rng.choice(
            [
                ("rectangle", ((0, 0), (2, 1)), False),
                ("rectangle", ((1, -0.2), (1, 1.2)), True),
                ("rectangle", ((-0.2, 0.5), (2.2, 0.5)), True),
                ("parallelogram", ((1.15, -0.2), (1.15, 1.2)), False),
                ("kite", ((0.3, 0.6), (1.7, 0.6)), False),
            ]
        )
        return make(
            "G3.SYM.IS_LINE",
            rung,
            "Is the dashed line a line of symmetry?",
            [{"draw": "polygon", "shape": sh, "lines": [line], "size": 100}],
            [
                tick(
                    "ans",
                    "yes" if ok else "no",
                    {"M_SYM_ANY_LINE": "yes"} if not ok else {"M_SYM_ANY_LINE": "no"},
                    [],
                    rng,
                )
            ],
            shape=sh,
        )
    if level == "Hard":
        sym = rng.choice(["all", "vh", "d", "v"])
        cells = _mosaic(rng, 6, 6, sym)
        n = len(S.symmetry_of(cells, 6, 6))
        wrong = {
            "M_SYM_MISSES_DIAGONAL": n - sum("diagonal" in s for s in S.symmetry_of(cells, 6, 6))
            if sym in ("all", "d")
            else -1
        }
        return make(
            "G3.SYM.MOSAIC",
            rung,
            "Draw all the lines of symmetry. Check the diagonals too. How many are there?",
            [{"draw": "grid", "cols": 6, "rows": 6, "cells": sorted(cells)}],
            [num("ans", n, wrong)],
            cells=sorted(cells),
        )
    kind = rng.random()
    if kind < 0.4:
        cells = _mosaic(rng, 8, 4, rng.choice(["vh", "v", "h"]))
        n = len(S.symmetry_of(cells, 8, 4))
        return make(
            "G3.SYM.RECT_MOSAIC",
            rung,
            "Draw all the lines of symmetry on this rectangle mosaic. How many are there?",
            [{"draw": "grid", "cols": 8, "rows": 4, "cells": sorted(cells)}],
            [num("ans", n, {"M_SYM_RECT_DIAGONAL": n + 2})],
            cells=sorted(cells),
        )
    if kind < 0.75:
        cells = _mosaic(rng, 6, 6, "none")
        return make(
            "G3.SYM.NONE",
            rung,
            "Does this pattern have a line of symmetry? Explain.",
            [{"draw": "grid", "cols": 6, "rows": 6, "cells": sorted(cells)}],
            [
                tick("yn", "no", {"M_SYM_ANY_LINE": "yes"}, [], rng),
                written("why", "No: folding on any of the 4 lines, the shaded squares do not match."),
            ],
            cells=sorted(cells),
        )
    return make(
        "G3.SYM.MUST_DIAGONAL",
        rung,
        "If a pattern has a horizontal and a vertical line of symmetry, must it also have a diagonal one? Explain.",
        [{"draw": "grid", "cols": 8, "rows": 4, "cells": sorted(_mosaic(rng, 8, 4, "vh"))}],
        [
            tick("yn", "no", {"M_SYM_MISSES_DIAGONAL": "yes"}, [], rng),
            written("why", "No: e.g. a rectangle pattern like this one has both but no diagonal line."),
        ],
    )
