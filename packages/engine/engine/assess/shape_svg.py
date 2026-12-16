"""The drawing primitives every geometry picture shares: one <svg> at `PX` mm a unit, polygons, lines, words."""

import html
from collections.abc import Callable, Sequence

PX = 0.35  # mm a drawing's unit prints at (same as `pictures.PX`)
INK, SHADE, STROKE = "#111", "#c8c8c8", 2.2
Pt = tuple[float, float]
P3 = tuple[float, float, float]


def _svg(w: float, h: float, inside: str) -> str:
    return (
        f'<svg class="fig" width="{w * PX:.1f}mm" height="{h * PX:.1f}mm" viewBox="0 0 {w:.0f} {h:.0f}"'
        f' fill="none" stroke="{INK}" stroke-width="{STROKE}" stroke-linejoin="round" stroke-linecap="round">'
        f"{inside}</svg>"
    )


def _poly(pts: Sequence[Pt], fill: str = "none", dash: bool = False, extra: str = "") -> str:
    d = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)
    da = ' stroke-dasharray="5 4"' if dash else ""
    return f'<polygon points="{d}" fill="{fill}"{da}{extra}/>'


def _line(a: Pt, b: Pt, dash: bool = False, extra: str = "") -> str:
    da = ' stroke-dasharray="5 4"' if dash else ""
    return f'<line x1="{a[0]:.1f}" y1="{a[1]:.1f}" x2="{b[0]:.1f}" y2="{b[1]:.1f}"{da}{extra}/>'


def _text(x: float, y: float, s: str, size: int = 13) -> str:
    return (
        f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" text-anchor="middle" fill="{INK}" stroke="none"'
        f' font-family="inherit">{html.escape(s)}</text>'
    )


def _fit(
    shapes: list[list[Pt]], inside: Callable[[Callable[[Pt], Pt]], str], box: float = 130, pad: float = 8
):
    """Scale and move a drawing so the points in `shapes` fill a `box`-wide picture; `inside` draws with the map."""
    xs = [x for s in shapes for x, _ in s]
    ys = [y for s in shapes for _, y in s]
    w, h = max(xs) - min(xs) or 1, max(ys) - min(ys) or 1
    k = (box - 2 * pad) / max(w, h)
    x0, y0 = min(xs), min(ys)

    def m(p: Pt) -> Pt:
        return (pad + (p[0] - x0) * k, pad + (p[1] - y0) * k)

    return _svg(w * k + 2 * pad, h * k + 2 * pad, inside(m))
