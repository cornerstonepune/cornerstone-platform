# ruff: noqa: F811  (the fixture `school` is imported, then named by each test)
"""Hidden: the family import's edges (ADR 0143): it never guesses a child, never overwrites the office, never prints a
person, and stops before writing on a file it cannot read. Made-up people, rolled back."""

from datetime import date, timedelta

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


# From the review of PR 1030 (ADR 0143 items 10-13).


def _parents(c, t, last):
    return [
        (r["first_name"], r["phone"])
        for r in c.execute(
            "select first_name, phone from pii.parent where tenant_id = %s and last_name = %s order by first_name",
            (t, last),
        ).fetchall()
    ]


def test_a_row_with_no_mobile_makes_its_family_once(school, tmp_path):
    c = school["c"]
    path = _file(
        tmp_path / "nomobile.csv",
        [
            _row(
                "Kiran", "Nophone", "Grade 2", ("Lata", "Nophone", "", "Mother")
            ),  # placed: found again by its child
            _row(
                "Pia", "Nocall", "Daycare", ("Gita", "Nocall", "not given", "Mother")
            ),  # unplaced: by its exception
        ],
    )
    first = importer.load(c, path, by="a test")
    assert (first["families_new"], first["parents_new"]) == (2, 2)
    again = importer.load(c, path, by="a test")
    assert (again["families_new"], again["parents_new"]) == (0, 0), (
        "a second run makes no family and no parent"
    )


def test_a_shared_mobile_under_another_name_is_a_second_parent_with_no_phone(school, tmp_path):
    c, t = school["c"], school["t"]
    shared = "9000000071"
    path = _file(
        tmp_path / "shared.csv",
        [
            _row(
                "Om",
                "Share",
                "Grade 2",
                ("Ana", "Share", shared, "Mother"),
                ("Dev", "Share", shared, "Father"),
            )
        ],
    )
    got = importer.load(c, path, by="a test")
    assert got["parents_new"] == 2 and got["families_new"] == 1
    assert _parents(c, t, "Share") == [("Ana", shared), ("Dev", None)]
    assert importer.load(c, path, by="a test")["parents_new"] == 0
    # the number already in the record, a parent of another name: the same family, a new parent, no phone
    later = _file(
        tmp_path / "later.csv", [_row("Ela", "Other", "Grade 1", ("Bela", "Other", shared, "Mother"))]
    )
    got = importer.load(c, later, by="a test")
    assert (got["families_new"], got["parents_new"]) == (0, 1)
    assert _parents(c, t, "Other") == [("Bela", None)]


def test_a_child_named_on_a_row_that_cannot_be_placed_is_not_listed_as_missing(school, tmp_path):
    c, t = school["c"], school["t"]
    path = _file(
        tmp_path / "daycare.csv",
        [_row("Tara", "Existing", "Daycare", ("Ila", "Existing", "9000000041", "Mother"))],
    )
    importer.load(c, path, by="a test")
    missing = c.execute(
        "select child_id from pii.family_exception where tenant_id = %s and reason = 'not_in_file'", (t,)
    ).fetchall()
    assert [r["child_id"] for r in missing] == [school["kept"]["Lost"]], (
        "Tara is named by the file; only Lost is not"
    )


def test_children_a_name_matches_twice_are_not_listed_as_missing(school):
    c, t = school["c"], school["t"]
    twin = c.execute("insert into child (tenant_id, band) values (%s, 'G3') returning id", (t,)).fetchone()[
        "id"
    ]
    c.execute(
        "insert into pii.child (tenant_id, child_id, first_name, last_name) values (%s, %s, 'Tara', 'Existing')",
        (t, twin),
    )
    importer.load(c, school["path"], by="a test")
    n = c.execute(
        "select count(*) as n from pii.family_exception where tenant_id = %s and reason = 'not_in_file'"
        " and child_id in (%s, %s)",
        (t, twin, school["kept"]["Tara"]),
    ).fetchone()["n"]
    assert n == 0


def test_numbers_of_two_families_go_to_the_older_and_are_listed(school, tmp_path):
    c, t = school["c"], school["t"]
    fams = {}
    for name, number, age in (("Old", "9000000081", "2 days"), ("New", "9000000082", "1 day")):
        fams[name] = c.execute(
            "insert into family (tenant_id, created_at) values (%s, now() - %s::interval) returning id",
            (t, age),
        ).fetchone()["id"]
        p = c.execute(
            "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
            (t, fams[name]),
        ).fetchone()["id"]
        c.execute(
            "insert into pii.parent (tenant_id, parent_id, first_name, last_name, phone) values (%s, %s, %s, 'Two', %s)",
            (t, p, name, number),
        )
    path = _file(
        tmp_path / "two.csv",
        [
            _row(
                "Juhi",
                "Two",
                "Grade 2",
                ("New", "Two", "9000000082", "Mother"),
                ("Old", "Two", "9000000081", "Father"),
            )
        ],
    )
    got = importer.load(c, path, by="a test")
    assert got["families_new"] == 0
    assert got["exceptions"].get("two_families") == 1 and 6 in got["exception_rows"]
    kid = c.execute(
        "select child_id from pii.child where tenant_id = %s and first_name = 'Juhi'", (t,)
    ).fetchone()
    linked = c.execute(
        "select family_id from family_child where child_id = %s", (kid["child_id"],)
    ).fetchone()
    assert linked["family_id"] == fams["Old"], "the older family, whichever number comes first"
    line = c.execute(
        "select family_id from pii.family_exception where tenant_id = %s and reason = 'two_families'", (t,)
    ).fetchone()
    assert line["family_id"] == fams["Old"]


def test_an_inactive_child_is_never_matched(school):
    c = school["c"]
    tara = school["kept"]["Tara"]
    c.execute("update child set active = false where id = %s", (tara,))
    got = importer.load(c, school["path"], by="a test")
    assert got["children_matched"] == 0
    assert (
        c.execute("select count(*) as n from family_child where child_id = %s", (tara,)).fetchone()["n"] == 0
    )


# From the review of PR 1037 (ADR 0143 items 14-16).


def test_the_engine_role_runs_the_import_and_every_child_it_touches_is_logged(school):
    """Live the engine is `app_engine`, which may not read or write `pii.child` itself (ADR 0143 item 14)."""
    c, t = school["c"], school["t"]
    c.execute("set role app_engine")
    try:
        got = importer.load(c, school["path"], by="a test")
    finally:
        c.execute("reset role")
    assert (got["children_matched"], got["children_new"]) == (1, 2)
    logged = {
        r["action"]
        for r in c.execute(
            "select action from access_log where tenant_id = %s and child_id = %s and actor = 'a test'",
            (t, school["kept"]["Tara"]),
        ).fetchall()
    }
    assert logged, "matching Tara by name is a read of her name, logged"
    asha = c.execute(
        "select l.action from access_log l join pii.child p on p.child_id = l.child_id"
        " where l.tenant_id = %s and p.first_name = 'Asha' and l.actor = 'a test'",
        (t,),
    ).fetchall()
    assert asha, "the child the import made is logged as written"


def test_a_child_already_in_another_family_stays_and_is_listed(school):
    """Tara is in family Y; row 10's numbers make family X. She stays in Y and is listed two_families (item 15)."""
    c, t = school["c"], school["t"]
    tara = school["kept"]["Tara"]
    y = c.execute("insert into family (tenant_id) values (%s) returning id", (t,)).fetchone()["id"]
    c.execute("insert into family_child (tenant_id, family_id, child_id) values (%s, %s, %s)", (t, y, tara))
    got = importer.load(c, school["path"], by="a test")
    assert (
        c.execute("select family_id from family_child where child_id = %s", (tara,)).fetchone()["family_id"]
        == y
    )
    line = c.execute(
        "select source_row, family_id from pii.family_exception where tenant_id = %s and reason = 'two_families'"
        " and child_id = %s",
        (t, tara),
    ).fetchall()
    assert [r["source_row"] for r in line] == [10] and line[0]["family_id"] != y
    assert got["exceptions"].get("two_families") == 1 and 10 in got["exception_rows"]


def test_a_playgroup_childs_birthday_under_two_is_kept(school, tmp_path):
    """A child of 18 months is a playgroup child, not a typing slip (item 16)."""
    c, t = school["c"], school["t"]
    born = date.today() - timedelta(days=548)
    path = _file(
        tmp_path / "small.csv",
        [
            _row(
                "Pia",
                "Small",
                "Grade 1",
                ("Ana", "Small", "9000000091", "Mother"),
                birthday=born.strftime("%d-%m-%Y"),
            )
        ],
    )
    got = importer.load(c, path, by="a test")
    assert got["dates_unread"] == 0
    held = c.execute(
        "select birthday from pii.child where tenant_id = %s and first_name = 'Pia'", (t,)
    ).fetchone()
    assert held["birthday"] == born


def _logged(c, t, child, action):
    return c.execute(
        "select count(*) as n from access_log where tenant_id = %s and child_id = %s and action = %s and actor = 'a test'",
        (t, child, action),
    ).fetchone()["n"]


def test_a_second_run_reads_no_name_it_has_already_listed(school):
    """The access log says whose name was read: a child already on the list as not in the file is not read again."""
    c, t = school["c"], school["t"]
    importer.load(c, school["path"], by="a test")
    importer.load(c, school["path"], by="a test")
    assert _logged(c, t, school["kept"]["Lost"], "read_pii_child") == 1


def test_a_row_with_no_mobile_matches_its_child_once(school, tmp_path):
    c, t = school["c"], school["t"]
    kiran = c.execute("insert into child (tenant_id, band) values (%s, 'G2') returning id", (t,)).fetchone()[
        "id"
    ]
    c.execute(
        "insert into pii.child (tenant_id, child_id, first_name, last_name) values (%s, %s, 'Kiran', 'Nophone')",
        (t, kiran),
    )
    path = _file(
        tmp_path / "nomobile.csv", [_row("Kiran", "Nophone", "Grade 2", ("Lata", "Nophone", "", "Mother"))]
    )
    importer.load(c, path, by="a test")
    assert _logged(c, t, kiran, "match_child") == 1, "one row, one look-up of its child's name"


def test_only_the_row_whose_own_numbers_hold_two_families_is_listed(school, tmp_path):
    """ADR 0143 item 13: a row's numbers. Kabir's row shares a number with Juhi's (one family by the chain), but his own
    numbers belong to one family only: he is not listed."""
    c, t = school["c"], school["t"]
    for name, number, age in (("Old", "9000000081", "2 days"), ("New", "9000000082", "1 day")):
        fam = c.execute(
            "insert into family (tenant_id, created_at) values (%s, now() - %s::interval) returning id",
            (t, age),
        ).fetchone()["id"]
        p = c.execute(
            "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
            (t, fam),
        ).fetchone()["id"]
        c.execute(
            "insert into pii.parent (tenant_id, parent_id, first_name, last_name, phone) values (%s, %s, %s, 'Two', %s)",
            (t, p, name, number),
        )
    path = _file(
        tmp_path / "chain.csv",
        [
            _row(
                "Juhi",
                "Two",
                "Grade 2",
                ("New", "Two", "9000000082", "Mother"),
                ("Old", "Two", "9000000081", "Father"),
            ),
            _row(
                "Kabir",
                "Two",
                "Grade 3",
                ("Old", "Two", "9000000081", "Father"),
                ("Esha", "Two", "9000000083", "Aunt"),
            ),
        ],
    )
    got = importer.load(c, path, by="a test")
    assert got["exceptions"].get("two_families") == 1
    rows = [
        r["source_row"]
        for r in c.execute(
            "select source_row from pii.family_exception where tenant_id = %s and reason = 'two_families'",
            (t,),
        ).fetchall()
    ]
    assert rows == [6]


def test_two_children_of_one_name_in_two_families_are_two_lines(school, tmp_path):
    """A child with no `child` row is told apart by its family, not by its name alone; a second run adds no third line."""
    c, t = school["c"], school["t"]
    path = _file(
        tmp_path / "same.csv",
        [
            _row("Mira", "Shah", "Daycare", ("Uma", "Shah", "9000000091", "Mother")),
            _row("Mira", "Shah", "Daycare", ("Ritu", "Shah", "9000000092", "Mother")),
        ],
    )
    importer.load(c, path, by="a test")
    importer.load(c, path, by="a test")
    n = c.execute(
        "select count(*) as n from pii.family_exception where tenant_id = %s and reason = 'daycare_only'"
        " and first_name = 'Mira' and last_name = 'Shah'",
        (t,),
    ).fetchone()["n"]
    assert n == 2
