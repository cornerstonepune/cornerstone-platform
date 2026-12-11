"""Where a question belongs among the calculation skills (ADR 0034). Pure: no database.

A calculation skill is one operation and one digit shape (`check.within`); its levels are taxonomy cases on
those numbers. A question belongs to the one skill whose shape it has, at the hardest of Easy · Medium · Hard
it is a case of when it is a straight calculation, or at Advance when it is any other kind. The bank's
questions (`engine bank rehome`) and an old paper's questions (W3, `legacy`) are placed by the same rule.
"""

from typing import Any

from engine.assess import taxonomy, verify

# a straight calculation, placed by its numbers: in a line, in columns or in a written method (ADR 0055)
from engine.assess.draw import STRAIGHT as CALCULATION

OPERATIONS = ("+", "-", "×", "÷")  # the ones the skills place
STRAIGHT = ("Hard", "Medium", "Easy")  # hardest first: a carry onto a zero is Hard even if it is one carry
OTHER = "Advance"  # the level of a question that is not a straight calculation


def shaped(skills: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The skills that have a shape: rows with `difficulty` whose levels say `within`."""
    return [s for s in skills if any("within" in lv.get("check", {}) for lv in s["difficulty"].values())]


def shape(skill: dict[str, Any]) -> list[dict[str, Any]]:
    """What any of the skill's levels holds: its levels' `within`, one or several. The tables' Easy to Hard leave out
    the facts that need the 11 and 12 tables and their Advance holds them (assumption A4), so the skill is both."""
    shapes = [lv["check"]["within"] for lv in skill["difficulty"].values() if "within" in lv.get("check", {})]
    return [w for i, w in enumerate(shapes) if w not in shapes[:i]]


def place(
    fmt: str, tags: dict[str, Any], skills: list[dict[str, Any]], case_matches: dict[str, Any]
) -> tuple[dict[str, Any], str] | None:
    """(skill, level) for one question, or None. Raises when two skills' shapes both hold it — a map defect."""
    home = [s for s in shaped(skills) if taxonomy.matches(shape(s), fmt, tags)]
    if len(home) > 1:
        raise ValueError(f"two skills hold the same question: {', '.join(s['code'] for s in home)}")
    if not home:
        return None
    s = home[0]
    for level in (*(STRAIGHT if fmt in CALCULATION else ()), OTHER):
        check = s["difficulty"].get(level, {}).get("check")
        if check and not verify.dimension_problems(tags, check, fmt, case_matches):
            return s, level
    return None
