"""3D solids drawn for geometry questions (ADR 0244): a flat-faced solid is its corners and its faces, so the
counts a question asks about come from the same lists the picture is drawn from. Hidden edges are dashed."""

import math
from collections.abc import Callable
from typing import Any

from engine.assess.shape_svg import P3, SHADE, Pt, fit, poly, seg, svg

# ------------------------------------------------------------------------------------------------------- 3D solids
# A solid with flat faces is its corners and its faces; the counts a question asks about come from these lists.


def _regular(n: int, r: float = 1.0, turn: float = 0.0) -> list[tuple[float, float]]:
    return [
        (r * math.cos(turn + 2 * math.pi * i / n), r * math.sin(turn + 2 * math.pi * i / n)) for i in range(n)
    ]


def prism(n: int, length: float = 1.6, r: float = 1.0) -> tuple[list[P3], list[list[int]]]:
    """A prism whose two ends are regular n-gons, lying along z."""
    end = _regular(n, r, math.pi / 2 + (math.pi / n if n % 2 == 0 else 0))
    v = [(x, y, 0.0) for x, y in end] + [(x, y, length) for x, y in end]
    faces = [list(range(n)), list(range(n, 2 * n))] + [
        [i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)
    ]
    return v, faces


def cuboid(a: float = 1.8, b: float = 1.0, c: float = 1.2) -> tuple[list[P3], list[list[int]]]:
    v = [(x, y, z) for x in (0, a) for y in (0, b) for z in (0, c)]
    idx = {p: i for i, p in enumerate(v)}

    def f(*ps: P3) -> list[int]:
        return [idx[p] for p in ps]

    faces = [
        f((0, 0, 0), (a, 0, 0), (a, b, 0), (0, b, 0)),
        f((0, 0, c), (a, 0, c), (a, b, c), (0, b, c)),
        f((0, 0, 0), (a, 0, 0), (a, 0, c), (0, 0, c)),
        f((0, b, 0), (a, b, 0), (a, b, c), (0, b, c)),
        f((0, 0, 0), (0, b, 0), (0, b, c), (0, 0, c)),
        f((a, 0, 0), (a, b, 0), (a, b, c), (a, 0, c)),
    ]
    return v, faces


def pyramid(n: int, h: float = 1.5, r: float = 1.0) -> tuple[list[P3], list[list[int]]]:
    """A pyramid on a regular n-gon base lying in y = 0, its apex above the middle."""
    base = _regular(n, r, math.pi / n)
    v = [(x, 0.0, z) for x, z in base] + [(0.0, h, 0.0)]
    faces = [list(range(n))] + [[i, (i + 1) % n, n] for i in range(n)]
    return v, faces


SOLIDS: dict[str, Callable[[], tuple[list[P3], list[list[int]]]]] = {
    "cube": lambda: cuboid(1, 1, 1),
    "cuboid": cuboid,
    "triangular_prism": lambda: prism(3, 2.0),
    "pentagonal_prism": lambda: prism(5, 2.0),
    "hexagonal_prism": lambda: prism(6, 2.0),
    "octagonal_prism": lambda: prism(8, 1.8),
    "square_pyramid": lambda: pyramid(4),
    "triangular_pyramid": lambda: pyramid(3, 1.4),  # a tetrahedron as children draw it
    "pentagonal_pyramid": lambda: pyramid(5),
    "hexagonal_pyramid": lambda: pyramid(6),
}
CURVED = ("cylinder", "cone", "sphere", "hemisphere")


def counts(solid: str) -> dict[str, int]:
    """Faces, edges and vertices of a flat-faced solid, counted from its own lists (Euler holds: F + V - E = 2)."""
    v, faces = SOLIDS[solid]()
    edges = {tuple(sorted((f[i], f[(i + 1) % len(f)]))) for f in faces for i in range(len(f))}
    return {"faces": len(faces), "edges": len(edges), "vertices": len(v)}


def face_shapes(solid: str) -> dict[str, int]:
    """How many faces of each 2D shape: a cube is {"square": 6}."""
    v, faces = SOLIDS[solid]()
    names = {3: "triangle", 5: "pentagon", 6: "hexagon", 8: "octagon"}
    out: dict[str, int] = {}
    for f in faces:
        if len(f) == 4:
            pts = [v[i] for i in f]
            sides = sorted(round(math.dist(pts[i], pts[(i + 1) % 4]), 6) for i in range(4))
            name = "square" if sides[0] == sides[-1] else "rectangle"
        else:
            name = names[len(f)]
        out[name] = out.get(name, 0) + 1
    return out


def _project(p: P3, yaw: float, pitch: float) -> tuple[float, float, float]:
    x, y, z = p
    x, z = x * math.cos(yaw) - z * math.sin(yaw), x * math.sin(yaw) + z * math.cos(yaw)
    y, z = y * math.cos(pitch) - z * math.sin(pitch), y * math.sin(pitch) + z * math.cos(pitch)
    return x, -y, z  # screen y grows downwards; z grows away from the viewer


def _view(spec: dict[str, Any]):
    """The solid's corners on the page and whether each face looks towards the viewer."""
    name = spec["solid"]
    v, faces = SOLIDS[name]()
    yaw, pitch = math.radians(spec.get("yaw", 28)), math.radians(spec.get("pitch", -22))
    if name.endswith("prism"):  # an end face almost towards the viewer, so the child sees what names it
        yaw, pitch = math.radians(spec.get("yaw", 32)), math.radians(spec.get("pitch", -16))
    c = [sum(p[i] for p in v) / len(v) for i in range(3)]
    pv = [_project((p[0] - c[0], p[1] - c[1], p[2] - c[2]), yaw, pitch) for p in v]

    def facing(f: list[int]) -> bool:
        a, b, d = (pv[i] for i in f[:3])
        n = (
            (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]),
            (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]),
            (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]),
        )
        mid = [sum(pv[i][k] for i in f) / len(f) for k in range(3)]
        if (
            sum(n[k] * mid[k] for k in range(3)) < 0
        ):  # the solid's middle is at 0: make the normal point outwards
            n = (-n[0], -n[1], -n[2])
        return n[2] < -1e-9  # towards the viewer (screen z negative)

    return pv, faces, [facing(f) for f in faces]


def visible_faces(spec: dict[str, Any]) -> list[int]:
    """The faces a child can see in the drawing: only these may be shaded and asked about."""
    return [i for i, s in enumerate(_view(spec)[2]) if s]


def solid(spec: dict[str, Any]) -> str:
    """A flat-faced solid seen from a little above and to the side; hidden edges dashed, `shade` faces filled.
    Curved solids are drawn by hand below."""
    name = spec["solid"]
    if name in CURVED:
        return _curved(name, spec)
    pv, faces, seen = _view(spec)
    edges: dict[tuple[int, int], bool] = {}
    for f, s in zip(faces, seen, strict=True):
        for i in range(len(f)):
            a, b = sorted((f[i], f[(i + 1) % len(f)]))
            e = (a, b)
            edges[e] = edges.get(e, False) or s
    shade: set[int] = set(spec.get("shade", []))
    pts2 = [(p[0], p[1]) for p in pv]

    def draw(m: Callable[[Pt], Pt]) -> str:
        out = [
            poly([m(pts2[i]) for i in faces[k]], fill=SHADE, extra=' stroke="none"') for k in shade if seen[k]
        ]
        out += [
            seg(m(pts2[a]), m(pts2[b]), dash=not vis)
            for (a, b), vis in sorted(edges.items(), key=lambda e: e[1])
        ]
        return "".join(out)

    return fit([pts2], draw, spec.get("size", 105))


def _curved(name: str, spec: dict[str, Any]) -> str:
    w = spec.get("size", 110)
    r, ry = 34, 11
    cx = w / 2
    if name == "sphere":
        return svg(
            w,
            90,
            f'<circle cx="{cx}" cy="45" r="38"/>'
            f'<path d="M{cx - 38},45 A38,12 0 0,0 {cx + 38},45"/>'
            f'<path d="M{cx - 38},45 A38,12 0 0,1 {cx + 38},45" stroke-dasharray="5 4"/>',
        )
    if name == "hemisphere":
        return svg(
            w,
            70,
            f'<ellipse cx="{cx}" cy="20" rx="38" ry="12"/>'
            f'<path d="M{cx - 38},20 A38,38 0 0,0 {cx + 38},20"/>',
        )
    if name == "cylinder":
        top, bot = 16, 96
        return svg(
            w,
            112,
            f'<ellipse cx="{cx}" cy="{top}" rx="{r}" ry="{ry}"/>'
            + seg((cx - r, top), (cx - r, bot))
            + seg((cx + r, top), (cx + r, bot))
            + f'<path d="M{cx - r},{bot} A{r},{ry} 0 0,0 {cx + r},{bot}"/>'
            f'<path d="M{cx - r},{bot} A{r},{ry} 0 0,1 {cx + r},{bot}" stroke-dasharray="5 4"/>',
        )
    if name == "cone":
        bot = 96
        return svg(
            w,
            112,
            seg((cx, 8), (cx - r, bot))
            + seg((cx, 8), (cx + r, bot))
            + f'<path d="M{cx - r},{bot} A{r},{ry} 0 0,0 {cx + r},{bot}"/>'
            f'<path d="M{cx - r},{bot} A{r},{ry} 0 0,1 {cx + r},{bot}" stroke-dasharray="5 4"/>',
        )
    raise KeyError(name)
