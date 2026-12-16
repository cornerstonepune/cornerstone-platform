"""Geometry, odd and even, and pattern questions for Grades 2 and 3, from Achal sir's level sheets (16 Dec 2026,
ADR 0244). Each kind is a function of a random draw that returns one `Item` of format "figure": its pictures
(`shape_pictures`) in `spec["figures"]`, and its answers.

The code decides every answer: a solid's faces, edges and vertices are counted from its own corner and face lists,
a pattern's lines of symmetry are found by flipping its cells, a net folds or not by rolling a cube over it. A wrong
option on a tick, or a wrong number, is built from one named mistake (`MISTAKES`), so a child's wrong answer names
the mistake behind it. Answers drawn on the page or explained in words go to the educator (`text`).
"""

import random
from collections.abc import Callable
from typing import Any

from engine.assess import g1_kinds as G1
from engine.assess import g1_length_kinds as G1L
from engine.assess.geo_angle_kinds import g3_angle_compare, g3_angle_degrees, g3_angle_name
from engine.assess.geo_face_net_kinds import g3_face_shapes, g3_nets
from engine.assess.geo_items import MISTAKES as GEO_MISTAKES
from engine.assess.geo_items import Item
from engine.assess.geo_solid_kinds import g2_count_parts, g2_name_solid, g3_count_parts
from engine.assess.geo_symmetry_kinds import g2_reflect, g2_sym_lines, g3_sym_all
from engine.assess.number_figure_kinds import g2_patterns, g3_odd_even_digit, g3_odd_even_rules

__all__ = ["LEVELS", "MISTAKES", "SETS", "build", "native"]

# ---------------------------------------------------------------------------------------------- the registry

# skill set code -> (grade, objective, rung, name, builder). One skill set per objective, so every question of a set
# is tagged to that one objective (question_objective is per skill set and template).
SETS: dict[str, tuple[str, str, str, str, Callable[[random.Random, str, str], Item]]] = {
    "GEO.3D.NAME": ("G2", "LO-G2-0506", "R55", "Naming 3D shapes", g2_name_solid),
    "GEO.3D.PARTS2": ("G2", "LO-G2-N005", "R56", "Faces, edges and vertices", g2_count_parts),
    "GEO.SYM.LINES": ("G2", "LO-G2-0548", "R57", "Lines of symmetry", g2_sym_lines),
    "GEO.SYM.REFLECT": ("G2", "LO-G2-0549", "R58", "Reflecting in a mirror line", g2_reflect),
    "NUM.PATTERN": ("G2", "LO-G2-0486", "R59", "Patterns and their rules", g2_patterns),
    "NUM.ODDEVEN": ("G3", "LO-G3-N037", "R60", "Odd or even by the ones digit", g3_odd_even_digit),
    "NUM.ODDEVEN.RULES": ("G3", "LO-G3-0939", "R61", "Odd and even rules", g3_odd_even_rules),
    "GEO.SYM.ALL": ("G3", "LO-G3-0947", "R62", "Every line of symmetry", g3_sym_all),
    "GEO.ANG.COMPARE": ("G3", "LO-G3-N038", "R63", "Comparing angles", g3_angle_compare),
    "GEO.ANG.NAME": ("G3", "LO-G3-N039", "R64", "Acute, right and obtuse", g3_angle_name),
    "GEO.ANG.DEGREES": ("G3", "LO-G3-N040", "R65", "Angles in degrees", g3_angle_degrees),
    "GEO.3D.PARTS3": ("G3", "LO-G3-N041", "R66", "Parts of a 3D shape", g3_count_parts),
    "GEO.3D.FACES": ("G3", "LO-G3-N042", "R67", "Shapes of faces", g3_face_shapes),
    "GEO.3D.NETS": ("G3", "LO-G3-N043", "R68", "Nets of 3D shapes", g3_nets),
    # Grade 1, the December evaluation's time, data and length (ADR 0245)
    "TIME.DAYS": ("G1", "LO-G1-0031", "R69", "Days of the week and months", G1.g1_days),
    "TIME.CLOCK": ("G1", "LO-G1-0033", "R70", "The clock to the hour and half hour", G1.g1_clock),
    "TIME.DAYPART": ("G1", "LO-G1-0034", "R71", "Morning, afternoon and evening", G1.g1_daypart),
    "TIME.CALENDAR": ("G1", "LO-G1-0035", "R72", "Reading a calendar", G1.g1_calendar),
    "DATA.TALLY5": ("G1", "LO-G1-0037", "R73", "Tally marks in fives", G1.g1_tally),
    "DATA.CARROLL": ("G1", "LO-G1-0040", "R74", "Carroll diagrams", G1.g1_carroll),
    "DATA.PICTOGRAM": ("G1", "LO-G1-0076", "R75", "Reading a pictogram", G1.g1_table),
    "LEN.COMPARE": ("G1", "LO-G1-0025", "R76", "Longer and shorter", G1L.g1_compare),
    "LEN.MEASURE": ("G1", "LO-G1-0027", "R77", "Measuring lines in centimetres", G1L.g1_measure),
}
MISTAKES = {**GEO_MISTAKES, **G1.MISTAKES}
LEVELS = ("Easy", "Medium", "Hard", "Advance")


def build(code: str, level: str, rng: random.Random, rung: str | None = None) -> Item:
    """One question of skill set `code` at `level`. Raises RuntimeError when a draw cannot make one (draw again)."""
    *_, r, _, fn = SETS[code]
    return fn(rng, rung or r, level)


def native(rng: random.Random, rung: str, signal: str, check: dict[str, Any]) -> Item:
    """The bank's door (`bands.NATIVE_GENERATORS["figure"]`): the level's rule names its set and level."""
    return build(check["set"], check["level"], rng, rung)
