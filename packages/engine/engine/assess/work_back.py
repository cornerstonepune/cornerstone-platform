"""Working a wrong answer back to the step it went wrong at (ADR 0203 item 4). Pure: no database, no model.

A question that states its numbers (`spec` a, b and `op`, or a, b, c and two `ops` for a two-step story) is worked
step by step. The child's written answer is matched against what each named mistake would give at each step
(`misconceptions.predict`), and against stopping after the first step. The first match is the explanation; no match
is said as none, never guessed. Every number here is computed, so the report can show the arithmetic itself.
"""

from typing import Any

from .misconceptions import predict
from .operations import compute, sign

STOPPED = "M_ONE_STEP_ONLY"


def _num(v: Any) -> int | None:
    try:
        return int(str(v).strip())
    except (TypeError, ValueError):
        return None


def _step(a: int, op: str, b: int, got: int, right: int) -> dict[str, Any]:
    return {"a": a, "op": op, "b": b, "got": got, "right": right}


def _ops(spec: dict[str, Any]) -> list[str] | None:
    """The question's operations as signs, or None when one is missing or unknown."""
    raw = spec.get("ops") or ([spec["op"]] if spec.get("op") else [])
    ops = [sign(o) for o in raw]
    if not ops or any(o is None for o in ops):
        return None
    return [o for o in ops if o is not None]


def _calc(op: str, a: int, b: int) -> int | None:
    try:
        return compute(op, a, b)
    except ValueError:
        return None


def _one_step(a: int, op: str, b: int, w: int) -> dict[str, Any] | None:
    s1 = _calc(op, a, b)
    if s1 is None or w == s1:
        return None
    for code, v in predict(op, a, b).items():
        if v == w:
            return {"code": code, "step": 1, "steps": [_step(a, op, b, w, s1)], "stopped": False}
    return None


def _first_step_slip(
    a: int, b: int, c: int, ops: list[str], w: int, s1: int, right: int
) -> dict[str, Any] | None:
    """A named mistake at the first step: stopped there, or the second step done right on it."""
    first = predict(ops[0], a, b)
    for code, v in first.items():
        if v == w:
            return {"code": code, "step": 1, "steps": [_step(a, ops[0], b, v, s1)], "stopped": True}
    for code, v in first.items():
        if _calc(ops[1], v, c) == w:
            return {
                "code": code,
                "step": 1,
                "steps": [_step(a, ops[0], b, v, s1), _step(v, ops[1], c, w, right)],
                "stopped": False,
            }
    return None


def _two_step(a: int, b: int, c: int, ops: list[str], w: int) -> dict[str, Any] | None:
    s1 = _calc(ops[0], a, b)
    right = None if s1 is None else _calc(ops[1], s1, c)
    if s1 is None or right is None or w == right:
        return None
    if w == s1:  # stopped after the first step, worked right
        return {
            "code": STOPPED,
            "step": 1,
            "steps": [_step(a, ops[0], b, s1, s1), _step(s1, ops[1], c, s1, right)],
            "stopped": True,
        }
    found = _first_step_slip(a, b, c, ops, w, s1, right)
    if found:
        return found
    for code, v in predict(ops[1], s1, c).items():  # the first step right, a named mistake at the second
        if v == w:
            return {
                "code": code,
                "step": 2,
                "steps": [_step(a, ops[0], b, s1, s1), _step(s1, ops[1], c, v, right)],
                "stopped": False,
            }
    return None


def work_back(spec: dict[str, Any] | None, wrote: Any) -> dict[str, Any] | None:
    """{code, step, steps, stopped} for the first step a named mistake explains, else None.

    `steps` are the lines to show, each `a op b`, what the child's working gave (`got`) and what it should give
    (`right`); `step` is the 1-based step the mistake is at; `stopped` says the child gave that step's number as
    the answer. A question with no numbers stated, or a reading that is not a whole number, has no work-back."""
    w = _num(wrote)
    if not spec or w is None:
        return None
    a, b, c = _num(spec.get("a")), _num(spec.get("b")), _num(spec.get("c"))
    ops = _ops(spec)
    if a is None or b is None or ops is None:
        return None
    if len(ops) == 1:
        return _one_step(a, ops[0], b, w)
    if c is None or len(ops) != 2:
        return None
    return _two_step(a, b, c, ops, w)
