# ruff: noqa: F811  (the fixture `school` is imported, then named by each test)
"""Hidden: the family import's edges (ADR 0143): it never guesses a child, never overwrites the office, never prints a
person, and stops before writing on a file it cannot read. Made-up people, rolled back."""

import pytest

from engine.family import importer
from tests.test_family_import import _file, _programme, _row, school  # noqa: F401


def test_a_name_that_matches_two_children_is_listed_never_guessed(school):
    c, t = school["c"], school["t"]
    twin = c.execute("insert into child (tenant_id, band) values (%s, 'G3') returning id", (t,)).fetchone()[
        "id"
    ]
    c.execute(
        "insert into pii.child (tenant_id, child_id, first_name, last_name) values (%s, %s, 'Tara', 'Existing')",
        (t, twin),
    )
    got = importer.load(c, school["path"], by="a test")
    assert got["exceptions"].get("name_matches_two") == 1
    assert 10 in got["exception_rows"]
    assert got["children_matched"] == 0
    n = c.execute(
        "select count(*) as n from family_child where child_id in (%s, %s)", (twin, school["kept"]["Tara"])
    ).fetchone()["n"]
    assert n == 0, "neither child is put in a family on a guess"
    assert c.execute("select count(*) as n from child where tenant_id = %s", (t,)).fetchone()["n"] == 5, (
        "no third Tara"
    )


def test_the_offices_correction_survives_a_second_run(school):
    c = school["c"]
    importer.load(c, school["path"], by="a test")
    tara = school["kept"]["Tara"]
    c.execute(
        "update year_programme set grade_code = 'G3', set_by = 'office', note = 'stays a year', recorded_by = 'office'"
        " where child_id = %s and grade_code = 'G4'",
        (tara,),
    )
    importer.load(c, school["path"], by="a test")
    assert dict(_programme(c, tara, "next"))["set_by"] == "office"
    assert _programme(c, tara, "next")["grade_code"] == "G3"


def test_two_grades_go_on_the_list_with_their_row_and_no_child_is_made(school, tmp_path):
    c, t = school["c"], school["t"]
    path = _file(
        tmp_path / "two.csv",
        [_row("Zoya", "Two", "Grade 2, Grade 3", ("Ana", "Two", "9000000051", "Mother"))],
    )
    got = importer.load(c, path, by="a test")
    assert got["exceptions"]["two_grades"] == 1 and got["exception_rows"] == [6]
    row = c.execute(
        "select source_row, programme_text, child_id from pii.family_exception where tenant_id = %s and reason = 'two_grades'",
        (t,),
    ).fetchone()
    assert (row["source_row"], row["programme_text"], row["child_id"]) == (6, "Grade 2, Grade 3", None)


def test_a_date_it_cannot_read_is_left_blank_and_counted(school, tmp_path):
    c, t = school["c"], school["t"]
    path = _file(
        tmp_path / "d.csv",
        [_row("Ivy", "Date", "Grade 2", ("Ana", "Date", "9000000061", "Mother"), birthday="sometime")],
    )
    got = importer.load(c, path, by="a test")
    assert got["dates_unread"] == 1
    assert (
        c.execute(
            "select birthday from pii.child where tenant_id = %s and first_name = 'Ivy'", (t,)
        ).fetchone()["birthday"]
        is None
    )


def test_nothing_it_prints_names_a_person(school, capsys):
    importer.load(school["c"], school["path"], by="a test")
    out = capsys.readouterr()
    for secret in ("Asha", "Kale", "Mina", "9000000011", "90000 00011", "Tara"):
        assert secret not in out.out + out.err, secret


def test_a_file_without_a_heading_it_reads_stops_before_anything_is_written(school, tmp_path):
    c, t = school["c"], school["t"]
    path = tmp_path / "bad.csv"
    path.write_text("a\nb\nc\nd\nChild First Name,Programs\nAsha,Grade 2\n")
    with pytest.raises(ValueError, match="Child Last Name"):
        importer.load(c, path, by="a test")
    assert c.execute("select count(*) as n from family where tenant_id = %s", (t,)).fetchone()["n"] == 0
