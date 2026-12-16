"""Nets drawn for geometry questions (ADR 0244): polygons on a plane, unfolded edge to edge. Whether six squares fold
into a cube is decided by rolling a cube across them, never by looking at the drawing."""

import math
from collections.abc import Callable, Iterable, Sequence
from typing import Any

from engine.assess.shape_svg import Pt, fit, poly

# ------------------------------------------------------------------------------------------------------------ nets
# A net is a list of polygons on a plane, built by unfolding faces edge to edge. Whether it folds into the solid is
# the spec's `folds`, decided by the code that chose it (a known list), never by looking at the drawing.

SQUARE = [(0, 0), (1, 0), (1, 1), (0, 1)]
# Six joined squares (a hexomino) fold into a cube or they do not; which is decided by rolling a cube across them
# (`folds_to_cube`), and the 35 hexominoes are found by growing shapes square by square (`hexominoes`).
Cells = tuple[tuple[int, int], ...]


def _norm(cells: Iterable[tuple[int, int]]) -> Cells:
    cells = list(cells)
    mx, my = min(c for c, _ in cells), min(r for _, r in cells)
    return tuple(sorted((c - mx, r - my) for c, r in cells))


def _free(cells: Iterable[tuple[int, int]]) -> Cells:
    """One name for a shape and every turn and flip of it: the smallest of its eight forms."""
    forms: list[Cells] = []
    pts = list(cells)
    for _ in range(4):
        pts = [(r, -c) for c, r in pts]
        forms += [_norm(pts), _norm([(-c, r) for c, r in pts])]
    return min(forms)


def hexominoes() -> list[Cells]:
    shapes = {((0, 0),)}
    for _ in range(5):
        shapes = {
            _free(set(s) | {(c + dc, r + dr)})
            for s in shapes
            for c, r in s
            for dc, dr in ((1, 0), (-1, 0), (0, 1), (0, -1))
            if (c + dc, r + dr) not in s
        }
    return sorted(shapes)


ROLL = {  # the face that comes to the bottom when the cube rolls one square that way, and where the others go
    (1, 0): {
        "bottom": "east",
        "east": "top",
        "top": "west",
        "west": "bottom",
        "north": "north",
        "south": "south",
    },
    (-1, 0): {
        "bottom": "west",
        "west": "top",
        "top": "east",
        "east": "bottom",
        "north": "north",
        "south": "south",
    },
    (0, 1): {
        "bottom": "south",
        "south": "top",
        "top": "north",
        "north": "bottom",
        "east": "east",
        "west": "west",
    },
    (0, -1): {
        "bottom": "north",
        "north": "top",
        "top": "south",
        "south": "bottom",
        "east": "east",
        "west": "west",
    },
}


def folds_to_cube(cells: Iterable[tuple[int, int]]) -> bool:
    """Roll a cube over the squares from the first: a net folds into a cube when each square meets a different face."""
    cells = set(cells)
    start: tuple[int, int] = min(cells)
    ident = {f: f for f in ("bottom", "top", "north", "south", "east", "west")}  # position -> cube face there
    seen = {start}
    todo: list[tuple[tuple[int, int], dict[str, str]]] = [(start, ident)]
    floor = {start: "bottom"}
    while todo:
        (c, r), at = todo.pop()
        for d, move in ROLL.items():
            nxt = (c + d[0], r + d[1])
            if nxt in cells and nxt not in seen:
                now = {pos: at[src] for src, pos in ((k, v) for k, v in _inverse(move).items())}
                seen.add(nxt)
                floor[nxt] = now["bottom"]
                todo.append((nxt, now))
    return len(seen) == 6 and len(set(floor.values())) == 6


def _inverse(move: dict[str, str]) -> dict[str, str]:
    """`move` says which old position's face lands at each new position; read it as old position -> new position."""
    return {old: new for new, old in move.items()}


CUBE_NETS = [h for h in hexominoes() if folds_to_cube(h)]
NOT_CUBE_NETS = [h for h in hexominoes() if not folds_to_cube(h)]


def _squares(cells: Sequence[tuple[int, int]], w: float = 1.0) -> list[list[Pt]]:
    return [[(c * w + x * w, r * w + y * w) for x, y in SQUARE] for c, r in cells]


def _tri_on(a: Pt, b: Pt, h: float, away: Pt) -> list[Pt]:
    """A triangle standing on segment a-b, its apex `h` out on the side away from the point `away`."""
    mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = math.hypot(dx, dy)
    tips = [(mx + dy / n * h, my - dx / n * h), (mx - dy / n * h, my + dx / n * h)]
    return [a, b, max(tips, key=lambda t: math.dist(t, away))]


def _pyramid_net(kind: str) -> list[list[Pt]]:
    """A pyramid's base with a triangle on each side; `pyramid_wrong:n,k` draws k triangles round an n-gon."""
    n: int = {
        "square_pyramid": 4,
        "triangular_pyramid": 3,
        "tetrahedron": 3,
        "pentagonal_pyramid": 5,
        "hexagonal_pyramid": 6,
    }.get(kind, 0)
    sides_drawn = 0
    if kind.startswith("pyramid_wrong:"):  # an n-gon base with the wrong number of triangles round it
        n, sides_drawn = (int(x) for x in kind.split(":")[1].split(","))
    base = [
        (math.cos(2 * math.pi * i / n - math.pi / 2), math.sin(2 * math.pi * i / n - math.pi / 2))
        for i in range(n)
    ]
    side = math.dist(base[0], base[1])
    h = side * (math.sqrt(3) / 2 if kind in ("triangular_pyramid", "tetrahedron") else 1.2)
    tris = [_tri_on(base[i], base[(i + 1) % n], h, (0, 0)) for i in range(sides_drawn or n)]
    return [base] + tris


def net_polys(kind: str) -> tuple[list[list[Pt]], list[tuple[Pt, float]]]:
    """A net's flat polygons, and its circles (for a cylinder or cone) as (centre, radius)."""
    if kind.startswith("cube:"):
        i = int(kind.split(":")[1])
        return _squares(CUBE_NETS[i]), []
    if kind.startswith("not_cube:"):
        i = int(kind.split(":")[1])
        return _squares(NOT_CUBE_NETS[i]), []
    if kind == "cuboid":
        # long faces in a row of 4 (2 wide, 1 tall alternating), two ends
        polys: list[list[Pt]] = []
        x = 0.0
        for w in (2, 1, 2, 1):
            polys.append([(x, 1), (x + w, 1), (x + w, 2), (x, 2)])
            x += w
        polys += [
            [(0.0, 0.0), (2.0, 0.0), (2.0, 1.0), (0.0, 1.0)],
            [(0.0, 2.0), (2.0, 2.0), (2.0, 3.0), (0.0, 3.0)],
        ]
        return polys, []
    if kind == "triangular_prism":
        rects: list[list[Pt]] = [[(0.0, i), (2.0, i), (2.0, i + 1.0), (0.0, i + 1.0)] for i in range(3)]
        h = math.sqrt(3) / 2
        return rects + [_tri_on((2, 1), (2, 2), h, (0, 1.5)), _tri_on((0, 1), (0, 2), h, (2, 1.5))], []
    if kind.endswith("_pyramid") or kind == "tetrahedron" or kind.startswith("pyramid_wrong:"):
        return _pyramid_net(kind), []
    if kind == "cylinder":
        return [[(0, 0), (3.2, 0), (3.2, 1.6), (0, 1.6)]], [((1.6, -0.5), 0.5), ((1.6, 2.1), 0.5)]
    if kind == "cone":  # a sector (its arc as short chords) with the circle base touching the arc's middle
        r, a0, a1 = 2.0, math.radians(60), math.radians(120)
        fan = [(0.0, 0.0)] + [
            (r * math.cos(a0 + (a1 - a0) * t / 24), r * math.sin(a0 + (a1 - a0) * t / 24)) for t in range(25)
        ]
        return [fan], [((0.0, r + 0.55), 0.55)]
    if kind == "hexagonal_prism":  # six side faces in a row, a hexagon on the second at each end
        rects = [[(i * 0.6, 0), (i * 0.6 + 0.6, 0), (i * 0.6 + 0.6, 1.8), (i * 0.6, 1.8)] for i in range(6)]
        hexes = [
            [
                (0.9 + 0.6 * math.cos(math.radians(60 * k)), cy + 0.6 * math.sin(math.radians(60 * k)))
                for k in range(6)
            ]
            for cy in (-0.52, 2.32)
        ]
        return rects + hexes, []
    raise KeyError(kind)


def net(spec: dict[str, Any]) -> str:
    polys, circles = net_polys(spec["net"])
    pts = [p for shape in polys for p in shape] + [
        (c[0] + dx * r, c[1] + dy * r) for c, r in circles for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
    ]

    def draw(m: Callable[[Pt], Pt]) -> str:
        out = [poly([m(p) for p in shape]) for shape in polys]
        for (cx, cy), r in circles:
            (x, y), (x2, _) = m((cx, cy)), m((cx + r, cy))
            out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{x2 - x:.1f}"/>')
        return "".join(out)

    return fit([pts], draw, spec.get("size", 130))


NET_FOLDS = {  # what each net folds into, for the code that asks about it
    "cuboid": "cuboid",
    "triangular_prism": "triangular prism",
    "square_pyramid": "square-based pyramid",
    "triangular_pyramid": "triangular-based pyramid",
    "tetrahedron": "tetrahedron",
    "pentagonal_pyramid": "pentagon-based pyramid",
    "hexagonal_pyramid": "hexagon-based pyramid",
    "cylinder": "cylinder",
    "cone": "cone",
    "hexagonal_prism": "hexagonal prism",
}
