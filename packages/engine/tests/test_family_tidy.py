"""#1296 `engine family tidy` and `engine family check records` (ADR 0194): the console is the one list of children,
families and staff. A school made for the test, made-up people (PLACEHOLDER names), rolled back."""

import csv
import os
import uuid

import psycopg
import pytest

from engine.core import db
from engine.family import check, importer, tidy
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

BY = "a test"
NAMES = ("Tidyfirst", "Tidylast", "Daycarekid", "Junkkid", "Movekid")


def _one(c, sql, *args):
    return c.execute(sql, args).fetchone()["id"]


@pytest.fixture
def school(monkeypatch):
    """This year and next, both campuses, one family with a mother's phone, no classes."""
    with db.connect() as c:
        slug = f"tidy-{uuid.uuid4().hex[:8]}"
        t = _one(c, "insert into tenant (slug, name) values (%s, 'Tidy') returning id", slug)
        monkeypatch.setenv("TENANT_SLUG", slug)
        this = rows.this_year(c, t)
        nxt = _one(
            c,
            "insert into academic_year (tenant_id, label, starts_on, ends_on) select tenant_id,"
            " to_char(ends_on + 1, 'YYYY') || '-' || to_char(ends_on + 366, 'YY'), ends_on + 1, ends_on + 365"
            " from academic_year where id = %s returning id",
            this,
        )
        camp = {
            r["name"]: r["id"]
            for r in c.execute("select id, name from campus where tenant_id = %s", (t,)).fetchall()
        }
        fam = _one(c, "insert into family (tenant_id) values (%s) returning id", t)
        par = _one(
            c,
            "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
            t,
            fam,
        )
        c.execute(
            "insert into pii.parent (tenant_id, parent_id, first_name, phone) values (%s, %s, 'Tidyparent', '9000000011')",
            (t, par),
        )
        yield {"c": c, "t": t, "this": this, "next": nxt, "camp": camp, "fam": fam}
        c.rollback()


def kid(s, grade, campus, first="Tidyfirst", last="Tidylast", *, band=None, fam=True, next_grade=None):
    """A child placed in `grade` at `campus` this year (and `next_grade` next year when given), in the family."""
    c, t = s["c"], s["t"]
    k = _one(c, "insert into child (tenant_id, band) values (%s, %s) returning id", t, band or grade)
    c.execute(
        "insert into pii.child (tenant_id, child_id, first_name, last_name) values (%s, %s, %s, %s)",
        (t, k, first, last),
    )
    if fam:
        c.execute(
            "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)", (k, t, s["fam"])
        )
    for year, g in ((s["this"], grade), (s["next"], next_grade or grade)):
        c.execute(
            "insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, intake, set_by,"
            " recorded_by) values (%s, %s, %s, %s, %s, 'continuing', 'file', %s)",
            (t, k, year, g, s["camp"][campus], BY),
        )
    return k


def a_class(s, grade, campus, label, section="A"):
    return _one(
        s["c"],
        "insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section, label)"
        " values (%s, %s, %s, %s, %s, %s) returning id",
        s["t"],
        s["camp"][campus],
        s["this"],
        grade,
        section,
        label,
    )


def enrol(s, child, cls, roll):
    s["c"].execute("select enrol_child(%s, %s, %s, current_date - 30, %s)", (child, cls, roll, BY))


def daycare_line(s, first="Daycarekid", words="Daycare Gurukul"):
    return _one(
        s["c"],
        "insert into pii.family_exception (tenant_id, family_id, first_name, last_name, programme_text, reason)"
        " values (%s, %s, %s, 'Tidylast', %s, 'daycare_only') returning id",
        s["t"],
        s["fam"],
        first,
        words,
    )


def junk(s, n=3):
    out = []
    for _ in range(n):
        k = _one(
            s["c"],
            "insert into child (tenant_id, band, active) values (%s, 'G2', false) returning id",
            s["t"],
        )
        s["c"].execute(
            "insert into pii.child (tenant_id, child_id, first_name) values (%s, %s, 'Junkkid')", (s["t"], k)
        )
        out.append(k)
    return out


def q(s, sql, *args):
    return s["c"].execute(sql, args).fetchone()


def _no_names(text):
    assert not any(n.lower() in str(text).lower() for n in NAMES), text


# --- the schema ------------------------------------------------------------------------------------------------------


def test_a_programme_without_a_grade_must_be_daycare(school):
    s = school
    k = _one(s["c"], "insert into child (tenant_id) values (%s) returning id", s["t"])
    with pytest.raises(psycopg.errors.CheckViolation):
        with s["c"].transaction():
            s["c"].execute(
                "insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, daycare,"
                " intake, set_by, recorded_by) values (%s, %s, %s, null, %s, false, 'continuing', 'file', %s)",
                (s["t"], k, s["this"], s["camp"]["Neev"], BY),
            )
    s["c"].execute(
        "insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, daycare,"
        " intake, set_by, recorded_by) values (%s, %s, %s, null, %s, true, 'continuing', 'file', %s)",
        (s["t"], k, s["this"], s["camp"]["Neev"], BY),
    )


# --- tidy: daycare-only children ---------------------------------------------------------------------------------------


@pytest.mark.parametrize(("words", "campus"), [("Daycare Gurukul", "Gurukul"), ("Daycare", "Neev")])
def test_a_daycare_only_line_becomes_a_child_in_its_family_on_its_campus(school, words, campus):
    s = school
    line = daycare_line(s, words=words)
    got = tidy.run(s["c"], by=BY, apply=True)
    assert got["daycare_children_made"] == 1
    made = q(s, "select child_id, resolved_at from pii.family_exception where id = %s", line)
    assert made["child_id"] is not None and made["resolved_at"] is not None
    k = made["child_id"]
    assert q(s, "select band, active from child where id = %s", k) == {"band": None, "active": True}
    assert q(s, "select family_id from family_child where child_id = %s", k)["family_id"] == s["fam"]
    assert q(s, "select first_name from pii.child where child_id = %s", k)["first_name"] == "Daycarekid"
    years = (
        s["c"]
        .execute(
            "select academic_year_id, grade_code, daycare, campus_id from year_programme where child_id = %s",
            (k,),
        )
        .fetchall()
    )
    assert {y["academic_year_id"] for y in years} == {s["this"], s["next"]}
    assert all(
        y["grade_code"] is None and y["daycare"] and y["campus_id"] == s["camp"][campus] for y in years
    )
    assert q(s, "select count(*) as n from enrolment where child_id = %s", k)["n"] == 0


# --- tidy: classes and enrolment ----------------------------------------------------------------------------------------


def test_graded_children_without_a_class_get_one_per_grade_and_campus_with_rolls_by_name(school):
    s = school
    k1g = a_class(s, "K1", "Gurukul", "K1")
    old = kid(s, "K1", "Gurukul", "Aold")
    enrol(s, old, k1g, "7")
    b = kid(s, "K1", "Neev", "Bkid", "Tidylast")
    a = kid(s, "K1", "Neev", "Akid", "Tidylast")
    g = kid(s, "K1", "Gurukul", "Ckid")
    n = kid(s, "N", "Gurukul", "Dkid")
    got = tidy.run(s["c"], by=BY, apply=True)
    assert sorted(got["classes_made"]) == ["K1 Neev", "N Gurukul"]
    assert got["children_enrolled"] == 4
    cls = {
        r["label"]: r
        for r in s["c"]
        .execute(
            "select label, section, grade_code, campus_id from school_class where tenant_id = %s", (s["t"],)
        )
        .fetchall()
    }
    assert cls["K1 Neev"]["section"] == "Neev" and cls["K1 Neev"]["campus_id"] == s["camp"]["Neev"]
    assert cls["N Gurukul"]["section"] == "Gurukul" and cls["N Gurukul"]["grade_code"] == "N"

    def where(child):
        return q(
            s,
            "select sc.label, e.roll_no from enrolment e join school_class sc on sc.id = e.class_id"
            " where e.child_id = %s and e.to_date is null",
            child,
        )

    assert where(a) == {"label": "K1 Neev", "roll_no": "1"}
    assert where(b) == {"label": "K1 Neev", "roll_no": "2"}
    assert where(g) == {"label": "K1", "roll_no": "8"}  # after the class's highest roll
    assert where(old) == {"label": "K1", "roll_no": "7"}  # untouched
    assert where(n)["label"] == "N Gurukul"
    moves = q(
        s,
        "select count(*) as n from change_log where table_name = 'child' and op = 'move' and tenant_id = %s",
        s["t"],
    )
    assert moves["n"] == 4  # each join is recorded like an office move


def test_a_child_whose_class_and_band_disagree_with_the_programme_is_moved(school):
    s = school
    g1, g2 = a_class(s, "G1", "Gurukul", "G1"), a_class(s, "G2", "Gurukul", "G2")
    k = kid(s, "G2", "Gurukul", "Movekid", band="G1")
    enrol(s, k, g1, "3")
    got = tidy.run(s["c"], by=BY, apply=True)
    assert got["children_moved"] == 1
    assert q(s, "select band from child where id = %s", k)["band"] == "G2"
    now = q(s, "select class_id from enrolment where child_id = %s and to_date is null", k)
    assert now["class_id"] == g2
    assert (
        q(
            s,
            "select count(*) as n from enrolment where child_id = %s and class_id = %s and to_date is not null",
            k,
            g1,
        )["n"]
        == 1
    )


def test_a_band_alone_that_disagrees_is_set_from_the_programme(school):
    s = school
    g2 = a_class(s, "G2", "Gurukul", "G2")
    k = kid(s, "G2", "Gurukul", band="G1")
    enrol(s, k, g2, "1")
    got = tidy.run(s["c"], by=BY, apply=True)
    assert got["children_moved"] == 1
    assert q(s, "select band from child where id = %s", k)["band"] == "G2"
    assert q(s, "select class_id from enrolment where child_id = %s and to_date is null", k)["class_id"] == g2


# --- tidy: junk ---------------------------------------------------------------------------------------------------------


def test_inactive_children_that_nothing_references_are_deleted_with_their_names(school):
    s = school
    gone = junk(s, 3)
    kept = junk(s, 1)[0]
    s["c"].execute(
        "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)",
        (kept, s["t"], s["fam"]),
    )
    active = kid(s, "G2", "Gurukul")
    got = tidy.run(s["c"], by=BY, apply=True)
    assert got["junk_deleted"] == 3
    assert q(s, "select count(*) as n from child where id = any(%s)", gone)["n"] == 0
    assert q(s, "select count(*) as n from pii.child where child_id = any(%s)", gone)["n"] == 0
    assert q(s, "select count(*) as n from child where id = any(%s)", [kept, active])["n"] == 2


# --- tidy: the run itself -----------------------------------------------------------------------------------------------


def test_a_dry_run_counts_and_writes_nothing_and_a_second_apply_changes_nothing(school):
    s = school
    daycare_line(s)
    kid(s, "PG", "Neev")
    junk(s, 2)
    before = q(
        s,
        "select (select count(*) from child where tenant_id = %s) as kids,"
        " (select count(*) from school_class where tenant_id = %s) as classes",
        s["t"],
        s["t"],
    )
    dry = tidy.run(s["c"], by=BY, apply=False)
    assert dry["daycare_children_made"] == 1 and dry["children_enrolled"] == 1 and dry["junk_deleted"] == 2
    assert dry["classes_made"] == ["PG Neev"]
    after = q(
        s,
        "select (select count(*) from child where tenant_id = %s) as kids,"
        " (select count(*) from school_class where tenant_id = %s) as classes",
        s["t"],
        s["t"],
    )
    assert after == before
    first = tidy.run(s["c"], by=BY, apply=True)
    assert first == dry
    again = tidy.run(s["c"], by=BY, apply=True)
    assert again == {
        "daycare_children_made": 0,
        "classes_made": [],
        "children_enrolled": 0,
        "children_moved": 0,
        "junk_deleted": 0,
    }
    _no_names(first)


@pytest.mark.usefixtures("forgets_what_it_commits")
def test_the_cli_prints_counts_and_labels_only(school):
    from tests.test_cli import run

    s = school
    daycare_line(s)
    kid(s, "N", "Neev")
    s["c"].commit()  # the CLI reads on its own connection; the fixture deletes what was committed
    out = run("family", "tidy")
    assert out.exit_code == 0, out.output
    assert "dry run" in out.output and "N Neev" in out.output
    _no_names(out.output)


# --- check records -------------------------------------------------------------------------------------------------------


def test_records_passes_on_a_tidy_school_and_fails_on_each_kind_of_drift(school):
    s = school
    assert "records" in check.NAMES
    kid(s, "PG", "Neev")
    daycare_line(s)
    junk(s, 1)
    ok, line = check.run(s["c"], "records")
    assert not ok and line.startswith("FAIL records: ")
    _no_names(line)
    tidy.run(s["c"], by=BY, apply=True)
    ok, line = check.run(s["c"], "records")
    assert ok, line

    # a graded child with no class
    kid(s, "K2", "Gurukul")
    assert not check.run(s["c"], "records")[0]
    tidy.run(s["c"], by=BY, apply=True)
    assert check.run(s["c"], "records")[0]

    # band disagreeing with the programme
    s["c"].execute("update child set band = 'G4' where tenant_id = %s and band = 'K2'", (s["t"],))
    assert not check.run(s["c"], "records")[0]
    tidy.run(s["c"], by=BY, apply=True)
    assert check.run(s["c"], "records")[0]

    # an active child with no programme this year
    k = kid(s, "G1", "Gurukul")
    tidy.run(s["c"], by=BY, apply=True)
    s["c"].execute("delete from year_programme where child_id = %s and academic_year_id = %s", (k, s["this"]))
    assert not check.run(s["c"], "records")[0]


def test_records_on_an_empty_school_fails():
    with db.connect() as c:
        slug = f"tidye-{uuid.uuid4().hex[:8]}"
        c.execute("insert into tenant (slug, name) values (%s, 'Tidy empty')", (slug,))
        os.environ["TENANT_SLUG"] = slug
        try:
            ok, line = check.run(c, "records")
            assert not ok, line
        finally:
            os.environ.pop("TENANT_SLUG", None)
            c.rollback()


# --- the importer stops drifting ----------------------------------------------------------------------------------------


def _file(tmp_path, children):
    """A children file in the export's shape: four title lines, the headings, one row a child."""
    heads = [*importer.CHILD, *(f"{p} {f}" for p in importer.PARENTS for f in importer.PARENT_FIELDS)]
    path = tmp_path / f"children-{uuid.uuid4().hex[:6]}.csv"
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        for _ in range(importer.HEADING_ROW - 1):
            w.writerow(["title"])
        w.writerow(heads)
        for ch in children:
            w.writerow([ch.get(h, "") for h in heads])
    return path


def test_a_known_child_keeps_its_family_when_a_later_file_brings_a_new_phone(school, tmp_path):
    s = school
    k = kid(s, "K2", "Gurukul", "Tidyfirst", "Tidylast")
    path = _file(
        tmp_path,
        [
            {
                "Child First Name": "Tidyfirst",
                "Child Last Name": "Tidylast",
                "Programs": "K2",
                "Parent1 First Name": "Newparent",
                "Parent1 Last Name": "Tidylast",
                "Parent1 Mobile": "9000000099",
                "Parent1 Relation": "Father",
            }
        ],
    )
    got = importer.load(s["c"], path, by=BY)
    assert got["families_new"] == 0
    assert q(s, "select family_id from family_child where child_id = %s", k)["family_id"] == s["fam"]
    assert q(s, "select count(*) as n from family where tenant_id = %s", s["t"])["n"] == 1


def test_a_partial_file_lists_no_child_not_in_file_unless_full(school, tmp_path):
    s = school
    kid(s, "K2", "Gurukul", "Tidyfirst", "Tidylast")
    other = kid(s, "G1", "Gurukul", "Otherkid", "Tidylast")
    path = _file(
        tmp_path,
        [
            {
                "Child First Name": "Tidyfirst",
                "Child Last Name": "Tidylast",
                "Programs": "K2",
                "Parent1 First Name": "Tidyparent",
                "Parent1 Mobile": "9000000011",
                "Parent1 Relation": "Mother",
            }
        ],
    )
    importer.load(s["c"], path, by=BY)
    listed = "select count(*) as n from pii.family_exception where child_id = %s and reason = 'not_in_file'"
    assert q(s, listed, other)["n"] == 0
    importer.load(s["c"], path, by=BY, full=True)
    assert q(s, listed, other)["n"] == 1


# --- review fixes: the engine's own role, refusals, daycare twins, phone before name -------------------------------------


def test_tidy_and_check_records_run_as_the_engines_own_role(school):
    """Live the engine is `app_engine`: no right on pii.child or pii.staff, names only through the logged doors."""
    s = school
    if not s["c"].execute("select 1 from pg_roles where rolname = 'app_engine'").fetchone():
        pytest.skip("no app_engine role on this copy")
    kid(s, "PG", "Neev", "Bfirst")
    kid(s, "PG", "Neev", "Afirst")
    daycare_line(s)
    junk(s, 2)
    s["c"].execute("set local role app_engine")
    got = tidy.run(s["c"], by=BY, apply=True)
    assert got["children_enrolled"] == 2 and got["junk_deleted"] == 2 and got["daycare_children_made"] == 1
    ok, line = check.run(s["c"], "records")
    assert ok, line
    s["c"].execute("reset role")
    rolls = (
        s["c"]
        .execute(
            "select p.first_name, e.roll_no from enrolment e join pii.child p on p.child_id = e.child_id"
            " where e.tenant_id = %s order by e.roll_no::int",
            (s["t"],),
        )
        .fetchall()
    )
    assert [r["first_name"] for r in rolls] == ["Afirst", "Bfirst"]


def test_a_child_in_a_class_on_another_campus_is_counted_refused_and_no_class_is_made(school):
    s = school
    k = kid(s, "G1", "Gurukul", band="G1")
    old = a_class(s, "G2", "Neev", "G2 Neev")
    enrol(s, k, old, "1")
    got = tidy.run(s["c"], by=BY, apply=True)
    assert got["children_moved"] == 0 and got["classes_made"] == []
    assert got["refused"] == {"other_campus": 1}
    assert q(s, "select count(*) as n from school_class where tenant_id = %s", s["t"])["n"] == 1


def test_a_daycare_line_naming_a_child_the_family_has_is_that_child_and_twins_make_one(school):
    s = school
    have = kid(s, "PG", "Neev", "Daycarekid", "Tidylast")
    first = daycare_line(s)
    twin = daycare_line(s, first="Twinkid")
    twin2 = daycare_line(s, first="Twinkid")
    got = tidy.run(s["c"], by=BY, apply=True)
    assert got["daycare_children_made"] == 1
    assert q(s, "select child_id as id from pii.family_exception where id = %s", first)["id"] == have
    a = q(s, "select child_id as id from pii.family_exception where id = %s", twin)["id"]
    assert a and a == q(s, "select child_id as id from pii.family_exception where id = %s", twin2)["id"]


def test_a_phone_that_finds_a_family_is_not_overruled_by_a_name_on_another_family(school, tmp_path):
    s = school
    other = _one(s["c"], "insert into family (tenant_id) values (%s) returning id", s["t"])
    s["c"].execute(
        "insert into pii.family_exception (tenant_id, family_id, first_name, last_name, programme_text, reason)"
        " values (%s, %s, 'Namedkid', 'Tidylast', 'Daycare', 'daycare_only')",
        (s["t"], other),
    )
    path = _file(
        tmp_path,
        [
            {
                "Child First Name": "Namedkid",
                "Child Last Name": "Tidylast",
                "Programs": "K2",
                "Parent1 First Name": "Tidyparent",
                "Parent1 Last Name": "Tidylast",
                "Parent1 Mobile": "9000000011",
                "Parent1 Relation": "Mother",
            }
        ],
    )
    importer.load(s["c"], path, by=BY)
    got = q(
        s,
        "select f.family_id from family_child f join child c on c.id = f.child_id where c.tenant_id = %s",
        s["t"],
    )
    assert got["family_id"] == s["fam"]
