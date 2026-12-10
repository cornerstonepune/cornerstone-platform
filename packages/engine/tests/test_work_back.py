"""ADR 0203 item 4: a wrong answer worked back to its step, on real answers from the G2 two-step paper (24 Sep 2026)."""

from engine.assess.work_back import work_back

TRAIN = {"a": 90, "b": 12, "c": 52, "ops": ["-", "+"], "structure": "SUB_ADD"}


def test_stopped_after_the_first_step():
    w = work_back(TRAIN, "78")
    assert w["code"] == "M_ONE_STEP_ONLY" and w["stopped"] and w["step"] == 1
    assert w["steps"][0] == {"a": 90, "op": "-", "b": 12, "got": 78, "right": 78}
    assert w["steps"][1]["right"] == 130


def test_added_where_the_story_takes_away_and_stopped():
    w = work_back({"a": 64, "b": 15, "c": 25, "ops": ["-", "+"]}, "79")
    assert w["code"] == "M_WRONG_OP" and w["stopped"] and w["steps"][0]["got"] == 79


def test_a_column_slip_at_the_second_step():
    # 87 - 16 = 71, then 71 - 18 with the smaller digit taken from the bigger: 67
    w = work_back({"a": 87, "b": 16, "c": 18, "ops": ["-", "-"]}, "67")
    assert w["step"] == 2 and w["steps"][1]["got"] == 67 and w["steps"][1]["right"] == 53
    assert w["code"].startswith("M_")


def test_no_named_mistake_is_said_as_none():
    assert work_back({"a": 73, "b": 21, "c": 24, "ops": ["-", "-"]}, "12") is None


def test_right_blank_or_no_numbers_has_no_work_back():
    assert work_back(TRAIN, "130") is None
    assert work_back(TRAIN, "") is None
    assert work_back({"question": "Explain why"}, "5") is None
    assert work_back(None, "5") is None


def test_one_step():
    w = work_back({"a": 62, "b": 27, "op": "-"}, "89")
    assert w["code"] == "M_WRONG_OP" and w["step"] == 1 and not w["stopped"]
