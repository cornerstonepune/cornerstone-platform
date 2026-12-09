"""The standard Grade 1-4 maths kit joins the school's catalogue for lessons (a clock, a ruler, scales, a jug, money)."""

from engine.curriculum.lessons import _catalogue


def test_the_kit_joins_the_catalogue_once_in_any_case():
    got = _catalogue(["Ruler", "counters"], ["ruler", "analogue clock", "counters", "measuring jug"])
    assert got == ["Ruler", "counters", "analogue clock", "measuring jug"]
