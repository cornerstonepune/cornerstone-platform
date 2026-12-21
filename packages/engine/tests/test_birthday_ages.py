"""Which birthdays a class list may hold (core/people.py AGE_YEARS): a Grade 5 child of 11 and a Grade 10 child of 16 are
read; 1990 is a typing slip."""

from datetime import date

import pytest

from engine.core.people import parse_birthday

TODAY = date(2026, 12, 21)


@pytest.mark.parametrize(
    "text, born",
    [("14/03/2015", date(2015, 3, 14)), ("2010-07-01", date(2010, 7, 1)), ("05/05/2023", date(2023, 5, 5))],
)
def test_school_ages_are_read(text, born):
    assert parse_birthday(text, TODAY) == born


@pytest.mark.parametrize("text", ["01/01/1990", "01/06/2026"])
def test_ages_no_class_holds_are_refused(text):
    with pytest.raises(ValueError, match="outside the ages a class list holds"):
        parse_birthday(text, TODAY)
