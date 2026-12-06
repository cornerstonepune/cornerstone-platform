"""The rule that reads a child's "Programs" text, proposes next year's programme and joins rows into families
(engine/family/programme.py, ADR 0143 items 1 to 4). Pure: the words and the grades' order are made up here as the
seeded rows give them."""

from engine.family import programme as p

W = {
    "Playgroup": p.Word("PG", "Neev", False),
    "K1 (Neev)": p.Word("K1", "Neev", False),
    "K1 (Gurukul)": p.Word("K1", "Gurukul", False),
    "K2": p.Word("K2", "Gurukul", False),
    "Grade 2": p.Word("G2", "Gurukul", False),
    "Grade 3": p.Word("G3", "Gurukul", False),
    "Grade 5": p.Word("G5", "Gurukul", False),
    "Daycare": p.Word(None, None, True),
    "Daycare Gurukul": p.Word(None, None, True),
}
ORDER = {"PG": 0, "N": 1, "K1": 2, "K2": 3, "G1": 4, "G2": 5, "G3": 6, "G4": 7, "G5": 8, "G6": 9}


def test_a_text_is_read_word_by_word_into_one_programme():
    assert p.read("Grade 2", W) == p.Placed("G2", "Gurukul", False)
    assert p.read(" K1 (Neev) , Daycare,", W) == p.Placed("K1", "Neev", True)
    assert p.read("Grade 3, Daycare Gurukul, Grade 3", W) == p.Placed("G3", "Gurukul", True)


def test_a_text_the_rule_cannot_place_is_never_guessed():
    assert p.read("Daycare", W) == p.Unplaced(p.DAYCARE_ONLY)
    assert p.read("Grade 2, Swimming", W) == p.Unplaced(p.UNKNOWN)
    assert p.read("Daycare, Swimming", W) == p.Unplaced(p.UNKNOWN)
    assert p.read("", W) == p.Unplaced(p.UNKNOWN)
    assert p.read("Grade 2, Grade 3", W) == p.Unplaced(p.TWO_GRADES)
    assert p.read("K1 (Neev), K1 (Gurukul)", W) == p.Unplaced(p.TWO_GRADES)


def test_next_year_is_the_next_grade_up_at_the_same_campus_or_the_one_that_has_it():
    assert p.next_year(p.Placed("G2", "Gurukul", False), ORDER, W) == p.Placed("G3", "Gurukul", False)
    assert p.next_year(p.Placed("K1", "Neev", False), ORDER, W) == p.Placed("K2", "Gurukul", False)


def test_the_top_grade_and_an_ambiguous_campus_go_to_the_office():
    assert p.next_year(p.Placed("G5", "Gurukul", False), ORDER, W) == p.Unplaced(p.TOP_GRADE)
    # K1 runs at Neev and Gurukul: a Nursery child at neither cannot be sent to one
    assert p.next_year(p.Placed("N", "Third", False), ORDER, W) == p.Unplaced(p.NO_CAMPUS)


def test_a_grade_the_school_does_not_offer_next_is_never_skipped():
    # ADR 0143 item 4 (and 17): next year is the grade one up in `grade.ord`. No word here offers Nursery, so a Playgroup
    # child is not moved two grades to K1: no campus offers the next grade, and the office decides.
    assert p.next_year(p.Placed("PG", "Neev", True), ORDER, W) == p.Unplaced(p.NO_CAMPUS)


def test_a_mobile_number_is_ten_digits_or_nothing():
    assert p.phone("+91 98765 43210") == "9876543210"
    assert p.phone("09876543210") == "9876543210"
    assert p.phone("98765-43210") == "9876543210"
    for bad in ("", "  ", "12345", "98765432101234"):
        assert p.phone(bad) is None, bad


def test_rows_sharing_any_parents_number_are_one_family_through_a_chain():
    rows = [
        ["9000000001", "9000000002"],  # 0
        ["9000000003", None],  # 1: alone
        ["9000000002", "9000000004"],  # 2: shares the second number of 0, in the other order
        [None, None],  # 3: no number, a family alone
        ["9000000004", None],  # 4: joined to 0 through 2
    ]
    assert p.families(rows) == [[0, 2, 4], [1], [3]]
