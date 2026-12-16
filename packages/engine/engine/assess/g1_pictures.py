"""Pictures for Grade 1 time, data and length questions (ADR 0245): a clock, a month's calendar, a ruler under a line,
lines to compare, tally marks, a row of small shapes, a pictogram and a Carroll diagram. Pure: each takes a picture's
spec and returns one <svg>; the numbers a question asks about are in the spec the code chose, never read off a drawing.
"""

import math
from typing import Any

from engine.assess.shape_svg import SHADE, seg, svg, words

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
CM = 28.0  # a centimetre on the ruler, in drawing units: 28 x 0.35 mm = 9.8 mm, near enough a real one is not implied


def clock(spec: dict[str, Any]) -> str:
    """An analogue clock at `h`:`m` (m a multiple of 15). The hour hand moves on past the hour as a real one does."""
    h, m, r, c = spec["h"], spec["m"], 52, 60
    out = f'<circle cx="{c}" cy="{c}" r="{r}"/><circle cx="{c}" cy="{c}" r="2.5" fill="#111"/>'
    for k in range(1, 13):
        a = math.radians(k * 30 - 90)
        out += words(c + 38 * math.cos(a), c + 38 * math.sin(a) + 4, str(k), 11)
        out += seg((c + 48 * math.cos(a), c + 48 * math.sin(a)), (c + r * math.cos(a), c + r * math.sin(a)))
    ha = math.radians((h % 12 + m / 60) * 30 - 90)
    ma = math.radians(m * 6 - 90)
    out += seg((c, c), (c + 24 * math.cos(ha), c + 24 * math.sin(ha)), extra=' stroke-width="4"')
    out += seg((c, c), (c + 38 * math.cos(ma), c + 38 * math.sin(ma)))
    return svg(120, 120, out)


def calendar(spec: dict[str, Any]) -> str:
    """One month: its name, the days Mon..Sun across the top, `days` dates starting under weekday `first` (0 = Mon)."""
    w, h0, cw, ch = 7 * 34, 44, 34, 24
    first, days = spec["first"], spec["days"]
    rows = (first + days + 6) // 7
    out = words(w / 2 + 2, 16, spec["month"], 14)
    out += "".join(words(2 + cw * i + cw / 2, h0 - 6, d, 11) for i, d in enumerate(DAYS))
    for d in range(1, days + 1):
        k = first + d - 1
        x, y = 2 + cw * (k % 7), h0 + ch * (k // 7)
        out += f'<rect x="{x}" y="{y}" width="{cw}" height="{ch}" stroke-width="1"/>'
        out += words(x + cw / 2, y + 17, str(d), 12)
    return svg(w + 4, h0 + ch * rows + 4, out)


def ruler(spec: dict[str, Any]) -> str:
    """A line of `cm` whole centimetres drawn over a ruler, starting at the ruler's `start` mark (0 unless a question
    is about starting somewhere else)."""
    n, start = spec.get("marks", spec["cm"] + spec.get("start", 0) + 2), spec.get("start", 0)
    x0, w = 10, spec.get("marks", spec["cm"] + start + 2) * CM + 20
    out = seg((x0 + start * CM, 14), (x0 + (start + spec["cm"]) * CM, 14), extra=' stroke-width="4"')
    out += f'<rect x="{x0 - 6}" y="26" width="{n * CM + 12}" height="34" stroke-width="1.4"/>'
    for k in range(n + 1):
        x = x0 + k * CM
        out += seg((x, 26), (x, 40), extra=' stroke-width="1.2"')
        out += words(x, 55, str(k), 11)
        if k < n:
            out += seg((x + CM / 2, 26), (x + CM / 2, 33), extra=' stroke-width="1"')
    return svg(w, 64, out + words(x0 + n * CM - 4, 22, "cm", 10))


def lines(spec: dict[str, Any]) -> str:
    """Lines to compare, one under another, each with its letter at its start (`lengths` in centimetres)."""
    ls = spec["lengths"]
    out = ""
    for i, n in enumerate(ls):
        y = 18 + 26 * i
        out += words(10, y + 5, "ABCDE"[i], 13) + seg(
            (26, y), (26 + n * CM * 0.6, y), extra=' stroke-width="3"'
        )
    return svg(30 + max(ls) * CM * 0.6 + 6, 26 * len(ls) + 10, out)


def tally(spec: dict[str, Any]) -> str:
    """`n` tally marks in fives: four upright and the fifth across them."""
    n, out, x = spec["n"], "", 6
    for g in range(0, n, 5):
        k = min(5, n - g)
        for i in range(min(k, 4)):
            out += seg((x + 9 * i, 6), (x + 9 * i, 38))
        if k == 5:
            out += seg((x - 4, 32), (x + 31, 12))
        x += 48 if k == 5 else 9 * k + 14
    return svg(max(x, 30), 44, out)


def icon(kind: str, x: float, y: float, s: float = 11, shaded: bool = False) -> str:
    """A small shape centred on (x, y): circle, square, triangle or star; `shaded` fills it grey."""
    fill = SHADE if shaded else "none"
    if kind == "circle":
        return f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{s:.1f}" fill="{fill}"/>'
    if kind == "square":
        return (
            f'<rect x="{x - s:.1f}" y="{y - s:.1f}" width="{2 * s:.1f}" height="{2 * s:.1f}" fill="{fill}"/>'
        )
    if kind == "triangle":
        pts = [(x, y - s), (x + s, y + s * 0.8), (x - s, y + s * 0.8)]
    else:  # star
        pts = [
            (x + (s if k % 2 == 0 else s * 0.45) * math.cos(math.radians(36 * k - 90)),
             y + (s if k % 2 == 0 else s * 0.45) * math.sin(math.radians(36 * k - 90)))
            for k in range(10)
        ]  # fmt: skip
    d = " ".join(f"{a:.1f},{b:.1f}" for a, b in pts)
    return f'<polygon points="{d}" fill="{fill}"/>'


def shapes(spec: dict[str, Any]) -> str:
    """A row of small shapes (`items`: [[kind, shaded], ...]) in the order given."""
    items = spec["items"]
    out = "".join(icon(k, 16 + 30 * i, 18, shaded=bool(sh)) for i, (k, sh) in enumerate(items))
    return svg(30 * len(items) + 6, 36, out)


def pictogram(spec: dict[str, Any]) -> str:
    """Rows of a pictogram: each row its name and as many of its shape as its count (`rows`: [[name, kind, n]])."""
    rows, out = spec["rows"], ""
    for i, (name, kind, n) in enumerate(rows):
        y = 20 + 30 * i
        out += f'<text x="4" y="{y + 5}" font-size="13" fill="#111" stroke="none" font-family="inherit">{name}</text>'
        out += "".join(icon(kind, 84 + 28 * j, y) for j in range(n))
    return svg(90 + 28 * max(r[2] for r in rows), 30 * len(rows) + 8, out)


def carroll(spec: dict[str, Any]) -> str:
    """A Carroll diagram: two column headings, two row headings, the shapes in their cells (`cells`: four lists of
    [kind, shaded], in the order top-left, top-right, bottom-left, bottom-right)."""
    cols, rows, cells = spec["cols"], spec["rows"], spec["cells"]
    lw, cw, ch = 86, 120, 64
    out = "".join(words(lw + cw * i + cw / 2, 18, c, 12) for i, c in enumerate(cols))
    for j, r in enumerate(rows):
        out += words(lw / 2, 28 + ch * j + ch / 2 + 4, r, 12)
    for k, cell in enumerate(cells):
        x, y = lw + cw * (k % 2), 28 + ch * (k // 2)
        out += f'<rect x="{x}" y="{y}" width="{cw}" height="{ch}" stroke-width="1.4"/>'
        out += "".join(
            icon(kind, x + 18 + 28 * (i % 4), y + 18 + 28 * (i // 4), 9, bool(sh))
            for i, (kind, sh) in enumerate(cell)
        )
    return svg(lw + 2 * cw + 4, 28 + 2 * ch + 4, out)


DRAWERS = {
    "clock": clock,
    "calendar": calendar,
    "ruler": ruler,
    "lines": lines,
    "tally": tally,
    "shapes": shapes,
    "pictogram": pictogram,
    "carroll": carroll,
}
