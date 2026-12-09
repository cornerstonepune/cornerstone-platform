"""#1333 (ADR 0194 follow-up): a child already in school this year who gets their first class from `engine family tidy`
is enrolled from the school year's start, so the attendance kept before the run still shows. A move of a child who
already has a class is dated today. Made-up people, rolled back."""

import os

import pytest

from engine.family import tidy
from tests.test_family_tidy import BY, a_class, enrol, kid, school  # noqa: F401  (fixture)

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _open(s, child):
    return (
        s["c"]
        .execute(
            "select e.from_date, y.starts_on from enrolment e join school_class sc on sc.id = e.class_id"
            " join academic_year y on y.id = sc.academic_year_id where e.child_id = %s and e.to_date is null",
            (child,),
        )
        .fetchone()
    )


def test_a_first_class_from_tidy_starts_at_the_school_years_start(school):  # noqa: F811  (the fixture, imported)
    s = school
    k = kid(s, "K1", "Neev", "Datekid")
    got = tidy.run(s["c"], by=BY, apply=True)
    assert got["children_enrolled"] == 1
    row = _open(s, k)
    assert row["from_date"] == row["starts_on"]


def test_a_child_moved_out_of_a_class_is_moved_from_today(school):  # noqa: F811  (the fixture, imported)
    s = school
    g1 = a_class(s, "G1", "Neev", "G1")
    k = kid(s, "G2", "Neev", "Movedatekid", band="G1")
    enrol(s, k, g1, "3")
    got = tidy.run(s["c"], by=BY, apply=True)
    assert got["children_moved"] == 1
    row = _open(s, k)
    today = s["c"].execute("select current_date as d").fetchone()["d"]
    assert row["from_date"] > row["starts_on"] and abs((row["from_date"] - today).days) <= 1
