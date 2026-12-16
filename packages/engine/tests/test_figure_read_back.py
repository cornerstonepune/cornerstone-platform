"""A drawn question (`figure`, ADR 0244/0245) read back from the bank's row prints: every paper path rebuilds a stored
question with `inventory.item_from_row`, which once had no working space for `figure` and stopped with a KeyError."""

import random

import pytest

from engine.assess import geometry_kinds, render
from engine.assess.pick import Sheet
from engine.w1_bank.inventory import item_from_row


@pytest.mark.parametrize("code", sorted(geometry_kinds.SETS))
def test_a_figure_question_prints_after_the_bank_reads_it_back(code):
    rng = random.Random(3)
    for level in geometry_kinds.LEVELS:
        for _ in range(50):  # a builder may refuse a draw it cannot make distinct; it then draws again
            try:
                item = geometry_kinds.build(code, level, rng)
                break
            except RuntimeError:
                continue
        d = item.to_dict()
        row = {**d, "item_key": item.item_id, "rung_code": item.rung, "skill_codes": item.skills}
        back = item_from_row({**row, "responses": [vars(r) for r in item.responses]})
        html = render.render_item(Sheet("CS000000", "G1", level, 1, "test", [back]), back, 1)
        assert 'data-r="' in html, (code, level)
