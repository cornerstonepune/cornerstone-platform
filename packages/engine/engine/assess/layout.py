"""How much working space each kind of question is printed with, in lines.

Every generator in `items.py` and `words.py` gives its own kind exactly this. A question read back
from the bank has no generator to ask, so `inventory.item_from_row` asks here. Before this table it asked
`verify.FORMATS`, which knows four kinds, and eight of the twelve kinds in the bank could not be
printed at all. `test_items` fails the moment a generator and this table disagree.
"""

WORKING_LINES = {
    "column_grid": 0,
    "bare_sum": 3,
    "missing_number": 1,
    "word_1step": 3,
    "word_2step": 4,
    "balance_scale": 1,
    "number_wall": 0,
    "number_line_jumps": 0,
    "estimate_then_calc": 2,
    "efficient_method": 3,
    "explain_claim": 3,
    "find_mistake": 2,
    "missing_digit": 2,
    "digit_cards": 3,
    "partition_scaffold": 0,
    "partial_worked": 0,
    "equation": 1,
    "fact_family": 0,
    "inverse_check": 2,
    "choose_estimate": 0,
    "possible_answer": 1,
    "odd_even": 0,
    "break_apart": 0,
    "tally": 0,
    "equal_groups": 0,
    "skip_counting": 0,
    "multiplication_square": 0,
    "repeated_subtraction": 0,
    "partitioning": 0,  # the written methods: every step a box, the boxes the working (ADR 0055)
    "grid_method": 0,
    "expanded_columns": 0,
    "lattice": 0,
    "chunking": 0,  # division's (ADR 0063)
    "long_division": 0,
    "multiples": 1,  # a list's groups, a yes-or-no, a digit sum (goals/md4c-multiples-and-factors.yaml)
    "card": 2,  # a kind of question that is a row; its own `working_lines` where it sets one (ADR 0075)
    "figure": 0,  # a drawn question: ticks, boxes and its own drawing space (ADR 0244, 0245)
}
