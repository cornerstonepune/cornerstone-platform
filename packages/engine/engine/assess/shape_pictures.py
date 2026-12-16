"""Shapes drawn for geometry questions: 3D solids, their nets, 2D shapes with or without symmetry, patterns on a
square grid, a mirror line to reflect in, and angles. Pure: each takes a picture's spec and returns one <svg>.

Every number a question asks about (faces, edges, lines of symmetry, an angle's size) is in the spec the code chose,
never read off the drawing, so the answer is the code's and the picture only shows it. Hidden edges of a solid are
dashed; a face the question names is shaded. A drawing's unit prints at `PX` mm, as `pictures` does.
"""

import html
import math
from collections.abc import Callable, Sequence
from typing import Any

from engine.assess import g1_pictures
from engine.assess.shape_nets import net
from engine.assess.shape_solids import solid
from engine.assess.shape_svg import INK, SHADE, Pt, fit, poly, seg, svg, words

# ------------------------------------------------------------------------------------------------------- 2D shapes


def polygon(spec: dict[str, Any]) -> str:
    """A 2D shape: a regular n-gon, or a named shape whose lines of symmetry are known (`SHAPE_LINES`)."""
    pts = shape_points(spec["shape"])
    lines = spec.get("lines", [])  # lines to draw (a dashed line the child judges), as pairs of points

    def draw(m: Callable[[Pt], Pt]) -> str:
        out = [poly([m(p) for p in pts], fill=SHADE if spec.get("fill") else "none")]
        out += [seg(m(a), m(b), dash=True, extra=' stroke-width="1.6"') for a, b in lines]
        return "".join(out)

    return fit([pts] + [list(line) for line in lines], draw, spec.get("size", 100))


SHAPE_LINES = {  # how many lines of symmetry each named shape has
    "square": 4,
    "rectangle": 2,
    "equilateral_triangle": 3,
    "isosceles_triangle": 1,
    "scalene_triangle": 0,
    "rhombus": 2,
    "parallelogram": 0,
    "kite": 1,
    "regular_pentagon": 5,
    "regular_hexagon": 6,
    "regular_octagon": 8,
    "irregular_octagon": 2,
    "arrow": 1,
    "trapezium": 1,
    "right_triangle": 0,
    "heart": 1,
    "semicircle": 1,
}


def shape_points(name: str) -> list[Pt]:
    reg = {
        "square": 4,
        "equilateral_triangle": 3,
        "regular_pentagon": 5,
        "regular_hexagon": 6,
        "regular_octagon": 8,
    }
    if name in reg:
        n = reg[name]
        return [
            (
                math.cos(2 * math.pi * i / n - math.pi / 2 + (math.pi / n if n % 2 == 0 else 0)),
                math.sin(2 * math.pi * i / n - math.pi / 2 + (math.pi / n if n % 2 == 0 else 0)),
            )
            for i in range(n)
        ]
    fixed: dict[str, list[Pt]] = {
        "rectangle": [(0, 0), (2, 0), (2, 1), (0, 1)],
        "isosceles_triangle": [(0, 1.6), (1, 0), (2, 1.6)],
        "scalene_triangle": [(0, 1.4), (0.5, 0), (2.2, 1.4)],
        "right_triangle": [(0, 0), (0, 1.5), (2, 1.5)],
        "rhombus": [(1, 0), (2, 0.7), (1, 1.4), (0, 0.7)],
        "parallelogram": [(0.5, 0), (2.3, 0), (1.8, 1), (0, 1)],
        "kite": [(1, 0), (1.7, 0.6), (1, 2), (0.3, 0.6)],
        "irregular_octagon": [(0.5, 0), (2, 0), (2.5, 0.5), (2.5, 1), (2, 1.5), (0.5, 1.5), (0, 1), (0, 0.5)],
        "arrow": [(0, 0.5), (1.2, 0.5), (1.2, 0), (2, 0.8), (1.2, 1.6), (1.2, 1.1), (0, 1.1)],
        "trapezium": [(0.5, 0), (1.7, 0), (2.2, 1.2), (0, 1.2)],
        "heart": [
            (1, 0.5),
            (1.3, 0.1),
            (1.7, 0),
            (2, 0.3),
            (2, 0.7),
            (1, 1.8),
            (0, 0.7),
            (0, 0.3),
            (0.3, 0),
            (0.7, 0.1),
        ],
        "semicircle": [(math.cos(math.pi * t / 16), -math.sin(math.pi * t / 16)) for t in range(17)],
    }
    return fixed[name]


# ------------------------------------------------------------------------------------------------- grids, patterns


def grid(spec: dict[str, Any]) -> str:
    """A square grid with shaded cells (a pattern, a flag, a mosaic, or half a shape) and an optional mirror line.
    `cells` are (col, row); `mirror` is {"x": col} for a vertical line or {"y": row} for a horizontal one."""
    cols, rows, cell = spec["cols"], spec["rows"], spec.get("cell", 14)
    pad = 6
    w, h = cols * cell + 2 * pad, rows * cell + 2 * pad
    out: list[str] = []
    for c, r in spec.get("cells", []):
        out.append(
            f'<rect x="{pad + c * cell}" y="{pad + r * cell}" width="{cell}" height="{cell}" fill="{INK}"'
            ' stroke="none"/>'
        )
    for c, r in spec.get("light", []):
        out.append(
            f'<rect x="{pad + c * cell}" y="{pad + r * cell}" width="{cell}" height="{cell}" fill="{SHADE}"'
            ' stroke="none"/>'
        )
    if spec.get("lines_grid", True):
        for i in range(cols + 1):
            out.append(
                seg((pad + i * cell, pad), (pad + i * cell, pad + rows * cell), extra=' stroke-width="0.6"')
            )
        for j in range(rows + 1):
            out.append(
                seg((pad, pad + j * cell), (pad + cols * cell, pad + j * cell), extra=' stroke-width="0.6"')
            )
    else:
        out.append(f'<rect x="{pad}" y="{pad}" width="{cols * cell}" height="{rows * cell}"/>')
    m = spec.get("mirror")
    if m and "x" in m:
        x = pad + m["x"] * cell
        out.append(seg((x, pad - 4), (x, pad + rows * cell + 4), extra=' stroke-width="3"'))
    if m and "y" in m:
        y = pad + m["y"] * cell
        out.append(seg((pad - 4, y), (pad + cols * cell + 4, y), extra=' stroke-width="3"'))
    return svg(w, h, "".join(out))


def symmetry_of(cells: set[tuple[int, int]], cols: int, rows: int) -> list[str]:
    """Which lines of symmetry a pattern on a cols x rows grid has: vertical, horizontal, and (square grids only)
    the two diagonals. Computed from the cells, so a pattern's count is never guessed."""
    out: list[str] = []
    if {(cols - 1 - c, r) for c, r in cells} == cells:
        out.append("vertical")
    if {(c, rows - 1 - r) for c, r in cells} == cells:
        out.append("horizontal")
    if cols == rows:
        if {(r, c) for c, r in cells} == cells:
            out.append("diagonal")
        if {(cols - 1 - r, rows - 1 - c) for c, r in cells} == cells:
            out.append("other diagonal")
    return out


def reflect(cells: Sequence[tuple[int, int]], mirror: dict[str, int]) -> list[tuple[int, int]]:
    """The cells of a shape's reflection in a grid line (`mirror` {"x": col} or {"y": row}, between cells)."""
    if "x" in mirror:
        return sorted((2 * mirror["x"] - 1 - c, r) for c, r in cells)
    return sorted((c, 2 * mirror["y"] - 1 - r) for c, r in cells)


def growing(spec: dict[str, Any]) -> str:
    """A growing pattern of squares: step k has `start + k*add` squares in a row (or an L), the next step a '?'."""
    start, add, shown = spec["start"], spec["add"], spec.get("shown", 3)
    cell, gap, pad = 12, 22, 6
    out: list[str] = []
    x = pad
    tallest = start + add * (shown - 1)
    for k in range(shown):
        n = start + add * k
        for i in range(n):
            col, row = i % 2, i // 2  # a column two wide, so steps read as towers
            out.append(
                f'<rect x="{x + col * cell}" y="{pad + (tallest // 2 + 1 - row) * cell}" width="{cell}"'
                f' height="{cell}"/>'
            )
        x += 2 * cell + gap
    out.append(words(x + cell, pad + (tallest // 2 + 1) * cell + 4, "?", 22))
    return svg(x + 3 * cell, pad * 2 + (tallest // 2 + 2) * cell, "".join(out))


# ---------------------------------------------------------------------------------------------------------- angles


def angle(spec: dict[str, Any]) -> str:
    """An angle of `deg` degrees: two arms from one corner, an arc at the corner. `turn` rotates it, `arms`
    sets the arms' lengths (a long-armed small angle tests the 'longer arms, bigger angle' mistake)."""
    deg, turn = spec["deg"], spec.get("turn", 0)
    a1, a2 = spec.get("arms", (60, 60))
    t0, t1 = math.radians(turn), math.radians(turn + deg)
    o = (0.0, 0.0)
    p1 = (a1 * math.cos(t0), -a1 * math.sin(t0))
    p2 = (a2 * math.cos(t1), -a2 * math.sin(t1))
    label = spec.get("label")

    def draw(m: Callable[[Pt], Pt]) -> str:
        oo, q1, q2 = m(o), m(p1), m(p2)
        k = math.dist(oo, q1) / a1
        r = 18 * k if deg != 90 else 11 * k
        out = [seg(oo, q1), seg(oo, q2)]
        if deg == 90:
            c1 = (oo[0] + r * math.cos(t0), oo[1] - r * math.sin(t0))
            c2 = (oo[0] + r * math.cos(t1), oo[1] - r * math.sin(t1))
            c3 = (c1[0] + c2[0] - oo[0], c1[1] + c2[1] - oo[1])
            out.append(
                f'<polyline points="{c1[0]:.1f},{c1[1]:.1f} {c3[0]:.1f},{c3[1]:.1f} {c2[0]:.1f},{c2[1]:.1f}"'
                ' stroke-width="1.4"/>'
            )
        else:
            s = (oo[0] + r * math.cos(t0), oo[1] - r * math.sin(t0))
            e = (oo[0] + r * math.cos(t1), oo[1] - r * math.sin(t1))
            big = 1 if deg > 180 else 0
            out.append(
                f'<path d="M{s[0]:.1f},{s[1]:.1f} A{r:.1f},{r:.1f} 0 {big},0 {e[0]:.1f},{e[1]:.1f}"'
                ' stroke-width="1.4"/>'
            )
        if label:
            mid = math.radians(turn + deg / 2)
            out.append(words(oo[0] + (r + 12) * math.cos(mid), oo[1] - (r + 12) * math.sin(mid) + 4, label))
        return "".join(out)

    return fit([[o, p1, p2]], draw, spec.get("size", 90), pad=16)


# ---------------------------------------------------------------------------------------------- the figure as a row


DRAWERS: dict[str, Callable[[dict[str, Any]], str]] = {
    "solid": solid,
    "net": net,
    "polygon": polygon,
    "grid": grid,
    "growing": growing,
    "angle": angle,
    **g1_pictures.DRAWERS,
}


def figures(spec: dict[str, Any]) -> str:
    """Every picture a question shows, in a row, each with its letter under it when there are several
    (`spec["figures"]`: [{"draw": "solid", "solid": "cube", "tag": "A"}, ...])."""
    out: list[str] = []
    for f in spec.get("figures", []):
        pic = DRAWERS[f["draw"]](f)
        tag = f.get("tag")
        cap = f'<div class="figtag">{html.escape(tag)}</div>' if tag else ""
        out.append(f'<div class="figcell">{pic}{cap}</div>')
    return f'<div class="figrow">{"".join(out)}</div>'
