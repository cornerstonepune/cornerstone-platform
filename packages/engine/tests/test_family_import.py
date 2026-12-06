"""`engine family import`: a made-up children file into the family record of a school made for the test (ADR 0143).
Every person here is made up; every row is rolled back."""

import csv
import os
import uuid
from datetime import timedelta

import pytest

from engine.core import db
from engine.family import importer
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

HEAD = list(importer.CHILD) + [
    f"{p} {f}" for p in importer.PARENTS for f in ("First Name", "Last Name", "Email", "Mobile", "Relation")
]


def _row(first, last, programs, p1=None, p2=None, birthday="", joined=""):
    """One child's line: p1/p2 are (first, last, mobile, relation)."""
    r = dict.fromkeys(HEAD, "")
    r.update(
        {
            "Child First Name": first,
            "Child Last Name": last,
            "Programs": programs,
            "Birthday": birthday,
            "Date of Joining": joined,
        }
    )
    for tag, p in (("Parent1", p1), ("Parent2", p2)):
        if p:
            r.update(
                {
                    f"{tag} First Name": p[0],
                    f"{tag} Last Name": p[1],
                    f"{tag} Mobile": p[2],
                    f"{tag} Relation": p[3],
                }
            )
    return [r[h] for h in HEAD]


def _file(path, lines):
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        for title in ("Children details", "Made-up school", "", ""):  # four lines above the headings (row 5)
            w.writerow([title])
        w.writerow(HEAD)
        w.writerows(lines)
    return path


@pytest.fixture
def school(monkeypatch, tmp_path):
    """A school of its own, this year, one existing child the file names (Tara, Grade 3) and one it does not."""
    with db.connect() as c:
        slug = f"f1i-{uuid.uuid4().hex[:8]}"
        t = c.execute(
            "insert into tenant (slug, name) values (%s, 'F1 import') returning id", (slug,)
        ).fetchone()["id"]
        monkeypatch.setenv("TENANT_SLUG", slug)
        year = rows.this_year(c, t)
        starts = c.execute("select starts_on from academic_year where id = %s", (year,)).fetchone()[
            "starts_on"
        ]
        kept = {}
        for first, last, band in (("Tara", "Existing", "G3"), ("Lost", "Child", "G1")):
            kept[first] = c.execute(
                "insert into child (tenant_id, band) values (%s, %s) returning id", (t, band)
            ).fetchone()["id"]
            c.execute(
                "insert into pii.child (tenant_id, child_id, first_name, last_name) values (%s, %s, %s, %s)",
                (t, kept[first], first, last),
            )
        mum, dad = ("Mina", "Kale", "+91 90000 00011", "Mother"), ("Raj", "Kale", "9000000012", "Father")
        path = _file(
            tmp_path / "children.csv",
            [
                _row(
                    "Asha", "Kale", "Grade 2", mum, dad, birthday="05-Jun-2018", joined="01-06-2019"
                ),  # row 6
                _row(
                    "Ravi",
                    "Kale",
                    "K1 (Neev), Daycare",
                    dad,
                    mum,
                    joined=(starts + timedelta(days=10)).strftime("%d-%m-%Y"),
                ),  # row 7
                _row("Mira", "Dane", "Daycare", ("Uma", "Dane", "9000000021", "Mother")),  # row 8
                _row("Neel", "Vora", "Grade 2, Swimming", ("Ved", "Vora", "9000000031", "Father")),  # row 9
                _row("tara ", "EXISTING", "Grade 3", ("Ila", "Existing", "9000000041", "Mother")),  # row 10
            ],
        )
        yield {"c": c, "t": t, "path": path, "kept": kept}
        c.rollback()


def _child(c, t, first):
    return c.execute(
        "select child_id from pii.child where tenant_id = %s and first_name = %s", (t, first)
    ).fetchone()["child_id"]


def _programme(c, child, which):
    """`which` is 'this' (the year of today) or 'next' (the year after it)."""
    order = "asc" if which == "this" else "desc"
    return c.execute(
        "select yp.grade_code, ca.name as campus, yp.daycare, yp.intake, yp.set_by from year_programme yp"
        f" join academic_year y on y.id = yp.academic_year_id join campus ca on ca.id = yp.campus_id"
        f" where yp.child_id = %s order by y.starts_on {order} limit 1",
        (child,),
    ).fetchone()


def test_the_file_forms_families_by_any_parents_number_and_places_each_child(school):
    c, t = school["c"], school["t"]
    got = importer.load(c, school["path"], by="a test")
    assert {k: got[k] for k in ("rows", "families", "families_new", "parents_new", "children_matched", "children_new")} == {
        "rows": 5, "families": 4, "families_new": 4, "parents_new": 5, "children_matched": 1, "children_new": 2,
    }  # fmt: skip
    assert got["placed_next_year"] == 3
    assert got["exceptions"] == {"daycare_only": 1, "unknown_programme": 1, "not_in_file": 1}
    assert got["exception_rows"] == [8, 9]
    assert got["dates_unread"] == 0
    fam = {
        r["first_name"]: r["family_id"]
        for r in c.execute(
            "select p.first_name, f.family_id from family_child f join pii.child p on p.child_id = f.child_id"
            " where f.tenant_id = %s",
            (t,),
        ).fetchall()
    }
    assert fam["Asha"] == fam["Ravi"], (
        "brothers and sisters listed with their parents in the other order are one family"
    )
    assert school["kept"]["Tara"] == _child(c, t, "Tara"), "the existing child is matched, never made twice"
    assert "Lost" not in fam
    phones = [
        r["phone"] for r in c.execute("select phone from pii.parent where tenant_id = %s", (t,)).fetchall()
    ]
    assert sorted(phones) == ["9000000011", "9000000012", "9000000021", "9000000031", "9000000041"]


def test_this_year_comes_from_the_file_and_next_year_from_the_rule(school):
    c, t = school["c"], school["t"]
    importer.load(c, school["path"], by="a test")
    ravi = _child(c, t, "Ravi")
    assert dict(_programme(c, ravi, "this")) == {
        "grade_code": "K1",
        "campus": "Neev",
        "daycare": True,
        "intake": "new",
        "set_by": "file",
    }
    assert dict(_programme(c, ravi, "next")) == {
        "grade_code": "K2", "campus": "Gurukul", "daycare": True, "intake": "continuing", "set_by": "rule",
    }  # fmt: skip
    asha = _child(c, t, "Asha")
    assert _programme(c, asha, "this")["intake"] == "continuing"
    assert _programme(c, asha, "next")["grade_code"] == "G3"
    assert _programme(c, school["kept"]["Tara"], "next")["grade_code"] == "G4"


def test_a_second_run_of_the_same_file_changes_nothing(school):
    c = school["c"]
    first = importer.load(c, school["path"], by="a test")
    again = importer.load(c, school["path"], by="a test")
    assert (again["families_new"], again["parents_new"], again["children_new"]) == (0, 0, 0)
    assert again["children_matched"] == 3
    assert again["exceptions"] == first["exceptions"]
    assert again["placed_next_year"] == first["placed_next_year"]


def test_a_dry_run_counts_and_writes_nothing(school):
    c, t = school["c"], school["t"]
    got = importer.load(c, school["path"], by="a test", dry_run=True)
    assert got["families"] == 4 and got["children_new"] == 2
    for table in ("family", "parent", "family_child", "year_programme", "pii.family_exception"):
        assert (
            c.execute(f"select count(*) as n from {table} where tenant_id = %s", (t,)).fetchone()["n"] == 0
        ), table


def test_a_dry_run_counts_only_what_this_file_gives(school, tmp_path):
    """The counts are the coordinator's check before the real run: lines and placements from this file's rows, never the
    school's older ones (Mira's and Neel's lines, the first file's placements)."""
    c = school["c"]
    importer.load(c, school["path"], by="a test")
    one = _file(tmp_path / "one.csv", [_row("Ivy", "One", "Grade 2", ("Ana", "One", "9000000071", "Mother"))])
    got = importer.load(c, one, by="a test", dry_run=True)
    assert got["placed_next_year"] == 1
    # every active child this file does not name: Tara, Lost, and the first file's Asha and Ravi
    assert got["exceptions"] == {"not_in_file": 4}
    assert got["exception_rows"] == []
