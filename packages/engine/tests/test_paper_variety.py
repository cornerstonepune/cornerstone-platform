"""A paper never prints the same question twice and mixes its kinds (Achal, 21 Dec 2026: CS7772A0, a Grade 3 home
assessment, printed "Name this prism by the shape of its ends" twice, both octagonal prisms, one turned 22 degrees).

The rows are shaped as live's GEO.3D.NAME Hard level was that day: 14 prism-end questions over 4 solids, each solid
drawn at several turns, and 7 riddles."""

import random

from engine.w2_print import variety

SOLIDS = ["triangular_prism", "pentagonal_prism", "hexagonal_prism", "octagonal_prism"]


def _prism(i: int, solid: str, yaw: int | None) -> dict:
    fig = {"draw": "solid", "solid": solid, **({"yaw": yaw} if yaw is not None else {})}
    return {
        "id": f"p{i}",
        "template": "G2.3D.PRISM_END",
        "stem": "Name this prism by the shape of its ends.",
        "spec": {"figures": [fig]},
    }


def _level() -> list[dict]:
    prisms = [_prism(i, SOLIDS[i % 4], [None, 22, 28, 40][i // 4]) for i in range(14)]
    riddles = [
        {"id": f"r{i}", "template": "G2.3D.RIDDLE", "stem": f"I have {i + 3} faces. What am I?", "spec": {}}
        for i in range(7)
    ]
    return prisms + riddles


def test_a_solid_turned_resized_or_relettered_is_the_same_question():
    a, b = _prism(0, "octagonal_prism", 22), _prism(1, "octagonal_prism", None)
    assert variety.twin(a) == variety.twin(b)
    assert variety.twin(a) != variety.twin(_prism(2, "hexagonal_prism", 22))
    nets = {
        "template": "G3.NET.CHOOSE",
        "stem": "Which net makes a cube?",
        "spec": {
            "figures": [
                {"net": "cube:1", "tag": "A", "size": 100},
                {"net": "not_cube:16", "tag": "B", "size": 100},
            ]
        },
    }
    swapped = {
        **nets,
        "spec": {
            "figures": [
                {"net": "not_cube:16", "tag": "A", "size": 90},
                {"net": "cube:1", "tag": "B", "size": 90},
            ]
        },
    }
    assert variety.twin(nets) == variety.twin(swapped)
    # the same numbers asked another way is another question; other numbers are another question
    assert variety.twin({"template": "MUL", "stem": "", "spec": {"a": 33, "b": 22}}) != variety.twin(
        {"template": "MUL", "stem": "", "spec": {"a": 34, "b": 22}}
    )


def test_a_paper_never_holds_twins_and_prints_every_kind_before_any_twice():
    for seed in range(200):
        rows = _level()
        random.Random(seed).shuffle(rows)
        got = variety.spread(rows, 4)
        assert len({variety.twin(q) for q in got}) == 4, seed
        assert {q["template"] for q in got} == {"G2.3D.PRISM_END", "G2.3D.RIDDLE"}, seed
        two = variety.spread(rows, 2)
        assert {q["template"] for q in two} == {"G2.3D.PRISM_END", "G2.3D.RIDDLE"}, seed


def test_the_papers_own_order_still_comes_before_the_mix():
    rows = _level()
    fresh = {"p0", "p1"}  # two prisms the child has not seen; everything else seen this week
    got = variety.spread(rows, 2, lambda r: (r["id"] not in fresh,))
    assert {q["id"] for q in got} == fresh


def test_twins_of_an_earlier_area_are_kept_off_and_a_level_of_twins_still_makes_its_paper():
    rows = [_prism(i, "octagonal_prism", y) for i, y in enumerate([None, 22, 28])]
    held = {variety.twin(rows[0])}
    other = [*rows, _prism(9, "hexagonal_prism", 10)]
    assert variety.spread(other, 1, held=held)[0]["id"] == "p9"
    # nothing but twins: the paper is still made (goals/l6-a-paper-is-always-made.yaml)
    assert len(variety.spread(rows, 3)) == 3


def test_spec_read_back_as_text_is_read_as_its_rows():
    a = _prism(0, "octagonal_prism", 22)
    b = {**a, "spec": '{"figures": [{"draw": "solid", "solid": "octagonal_prism"}]}'}
    assert variety.twin(a) == variety.twin(b)
