"""One unit through the chain (ADRs 0128, 0129): load, write, place, check, gaps. Proposals and a result only."""

from collections.abc import Callable
from typing import Any

from engine.core import db
from engine.skills.machines import Ask

CeilingError = type("CeilingError", (Exception,), {"__doc__": "The next call could pass the spend ceiling: not made."})


def estimate(conn: db.Conn, t: db.Id, unit: dict[str, Any], grade: str, subject: str) -> float:
    """Rupees the run is expected to cost, from seeded prices. Makes no model call."""
    raise NotImplementedError


def build(
    conn: db.Conn,
    t: db.Id,
    unit: dict[str, Any],
    grade: str,
    subject: str,
    ask: Ask,
    spent: Callable[[], float],
    max_inr: float,
) -> dict[str, Any]:
    """{spend_inr, objectives: [{code, source, wording, topic, competency, competency_reason, maker, checker, checked}],
    not_objectives: [{source, reason}], held: [{source, faults}], ncert: [{outcome, covered_by, gap}]}. `checked` is
    "pass" only from the checker; a row refused twice is in `held` and not in `objectives`. `spent` is the run's real
    spend so far, read before every call: at or past `max_inr`, CeilingError and no call."""
    raise NotImplementedError
