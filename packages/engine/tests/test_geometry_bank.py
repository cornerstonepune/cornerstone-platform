"""The G2/G3 geometry bank (ADR 0244): pictures drawn by code, answers computed by code.

A shape question is only as good as the fact behind its picture: a cube drawn with the wrong
number of edges, or a net that cannot fold, teaches the wrong thing and marks a right child wrong.
"""

import json
import random
from pathlib import Path

import pytest

from engine.assess import bands, evaluate, geometry_kinds, render, shape_nets, shape_pictures, shape_solids
from engine.assess.pick import Sheet
from engine.w1_bank.inventory import item_from_row

SEED = Path(__file__).resolve().parents[3] / "supabase" / "seed"


def test_solids_have_the_faces_edges_and_vertices_children_count():
    assert shape_solids.counts("cube") == {"faces": 6, "edges": 12, "vertices": 8}
    assert shape_solids.counts("triangular_prism") == {"faces": 5, "edges": 9, "vertices": 6}
    assert shape_solids.counts("square_pyramid") == {"faces": 5, "edges": 8, "vertices": 5}
    for solid in shape_solids.SOLIDS:
        c = shape_solids.counts(solid)
        assert c["faces"] - c["edges"] + c["vertices"] == 2, (
            solid
        )  # Euler, for every flat-faced solid we draw


def test_exactly_eleven_hexominoes_fold_into_a_cube():
    shapes = shape_nets.hexominoes()
    assert len(shapes) == 35
    assert sum(shape_nets.folds_to_cube(s) for s in shapes) == 11


def test_symmetry_is_found_from_the_cells_not_assumed():
    # an L of three cells on a 2x2 grid has one diagonal line and nothing else
    assert shape_pictures.symmetry_of({(0, 0), (0, 1), (1, 1)}, 2, 2) == ["other diagonal"]
    full = {(c, r) for c in range(2) for r in range(2)}
    assert {"vertical", "horizontal"} <= set(shape_pictures.symmetry_of(full, 2, 2))


@pytest.mark.parametrize("code", sorted(geometry_kinds.SETS))
def test_every_set_builds_and_prints_at_every_level_with_known_mistakes(code):
    rng = random.Random(7)
    for level in geometry_kinds.LEVELS:
        item = _build(code, level, rng)
        assert item.responses, (code, level)
        for r in item.responses:
            for m in r.misconceptions or {}:
                assert m in geometry_kinds.MISTAKES, (code, level, m)
        # printed as a paper prints it: read back from the bank's row (every paper path goes through item_from_row)
        d = item.to_dict()
        row = {"item_key": item.item_id, "rung_code": item.rung, "skill_codes": item.skills, **d}
        item = item_from_row({**row, "responses": [vars(r) for r in item.responses]})
        html = render.render_item(Sheet("CS000000", "G3", level, 1, "test", [item]), item, 1)
        assert 'data-r="' in html, (code, level)


def _build(code, level, rng):
    for _ in range(50):  # a builder may refuse a draw it cannot make distinct; it then draws again
        try:
            return geometry_kinds.build(code, level, rng)
        except RuntimeError:
            continue
    raise AssertionError(f"{code} {level} never built")


def test_a_wrong_tick_names_the_mistake_behind_it():
    r = {
        "kind": "tick",
        "answer": "even",
        "options": ["odd", "even"],
        "misconceptions": {"M_OE_FIRST_DIGIT": "odd"},
    }
    assert evaluate.judge("computable", r, "even") == ("correct", [])
    assert evaluate.judge("computable", r, "odd") == ("wrong", ["M_OE_FIRST_DIGIT"])


def test_the_bank_reaches_geometry_through_the_figure_format():
    rng = random.Random(1)
    item = bands.native_item("figure", {"set": "GEO.3D.NETS", "level": "Hard"}, rng, "R68", None)
    assert item.responses


def test_seeds_name_every_set_and_mistake():
    skill_sets = {s["code"]: s for s in json.loads((SEED / "skill_sets.json").read_text())["skill_sets"]}
    mistakes = {m["code"] for m in json.loads((SEED / "misconceptions.json").read_text())["misconceptions"]}
    for code, spec in geometry_kinds.SETS.items():
        s = skill_sets[code]
        assert s["rung_code"] == spec[2]
        assert set(s["difficulty"]) == set(geometry_kinds.LEVELS)
        assert set(s["misconception_codes"]) <= mistakes
