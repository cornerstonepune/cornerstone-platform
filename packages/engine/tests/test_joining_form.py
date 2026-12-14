"""The joining form (ADR 0234, `pii.joining_form`): an admission asks the family once; a parent of that family alone saves
a part, checked against the school's questions (keys, kinds, options, needed answers, a detail when a yes asks for one);
a later save supersedes, the same save writes nothing; the form is signed only once every part that is not optional is
saved; staff read each part by its right (everyday with `children`, growing up with `child_health`, home with
`families`), every read logged; the office sees counts and dates, never answers. Every person is made up; rolled back."""

import os
import uuid
from datetime import date

import psycopg
import pytest
from psycopg.types.json import Jsonb

from engine.core import db
from engine.family import admit as rules
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

PARTS = {
    "child": {
        "gender": "Girl",
        "born_in": "Pune",
        "nationality": "Indian",
        "languages_home": ["English", "Marathi"],
    },
    "health": {
        "allergic": True,
        "allergy": "Peanuts: lips swell",
        "food_avoid": ["Peanuts"],
        "medicine": False,
        "blood_group": "B+",
    },
    "growing": {
        "condition": False,
        "milestones": False,
        "outside_help": True,
        "outside_help_detail": "Speech therapy, 2025",
        "extra_support": False,
    },
    "contacts": {
        "c1_name": "Made Mum",
        "c1_relation": "Mother",
        "c1_phone": "9000000101",
        "c2_name": "Made Dad",
        "c2_relation": "Father",
        "c2_phone": "9000000102",
    },
    "home": {
        "address": "1 Made-up Lane",
        "city": "Pune",
        "pin": "411001",
        "mother_occupation": "Architect",
        "mother_email": "parent@example.com",
    },
}


def _one(c, sql, *args):
    return c.execute(sql, args).fetchone()


@pytest.fixture
def school():
    """One made-up family (a mother) with one child, asked for by an admission; a second family's parent; the school's
    own tenant, so its questions and roles are the real ones."""
    with db.connect() as c:
        t = _one(c, "select id from tenant where slug = %s", db.tenant_slug())["id"]

        def family(phone):
            fam = _one(c, "insert into family (tenant_id) values (%s) returning id", t)["id"]
            par = _one(
                c,
                "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
                t,
                fam,
            )["id"]
            c.execute(
                "insert into pii.parent (tenant_id, parent_id, first_name, last_name, phone)"
                " values (%s, %s, 'Made', 'Upmum', %s)",
                (t, par, phone),
            )
            return fam, par

        fam, mum = family(f"90{uuid.uuid4().int % 10**8:08d}")
        _, stranger = family(f"91{uuid.uuid4().int % 10**8:08d}")
        kid = _one(c, "insert into child (tenant_id) values (%s) returning id", t)["id"]
        c.execute("select pii.add_child(%s, 'Madekid', 'Upmum', %s, 'a test')", (kid, date(2021, 5, 4)))
        c.execute(
            "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)", (kid, t, fam)
        )
        yield {"c": c, "t": t, "fam": fam, "mum": mum, "stranger": stranger, "kid": kid}
        c.rollback()


def _ask(s):
    s["c"].execute(
        "insert into pii.joining_form (tenant_id, child_id, kind, via) values (%s, %s, 'ask', 'admission')",
        (s["t"], s["kid"]),
    )


def _save(s, part, answers, parent=None):
    return _one(
        s["c"],
        "select pii.parent_joining_form_save(%s, %s, %s, %s) as id",
        parent or s["mum"],
        s["kid"],
        part,
        Jsonb(answers),
    )["id"]


def _refused(s, code, part, answers, parent=None):
    c = s["c"]
    c.execute("savepoint x")
    with pytest.raises(psycopg.Error) as e:
        _save(s, part, answers, parent)
    c.execute("rollback to savepoint x")
    assert e.value.sqlstate == code, e.value


def _rows(s, kind):
    return _one(
        s["c"], "select count(*) as n from pii.joining_form where child_id = %s and kind = %s", s["kid"], kind
    )["n"]


def test_an_admission_asks_the_family_once_and_sends_nothing():
    with db.connect() as c:
        this = rows.this_year(c)
        label = _one(c, "select label from academic_year where id = %s", this)["label"]
        a = rules.Admission(
            first="Joinkid",
            last=f"Up{uuid.uuid4().hex[:6]}",
            birthday=date(2021, 6, 1),
            year=label,
            grade="K1",
            campus="Neev",
            daycare=False,
            joins_on=None,
            parents=(rules.Parent("Joinmum", "Up", f"92{uuid.uuid4().int % 10**8:08d}", "", "Mother"),),
        )
        got = rules.admit(c, a, by="admissions: a test")
        assert got["child"]
        asks = c.execute(
            "select via from pii.joining_form where child_id = %s and kind = 'ask'", (got["child"],)
        ).fetchall()
        assert [r["via"] for r in asks] == ["admission"]
        rules._ask_joining_form(c, rules.importer._Run(c, "a test").t, got["child"])  # again: still one
        assert (
            _one(c, "select count(*) as n from pii.joining_form where child_id = %s", got["child"])["n"] == 1
        )
        c.rollback()


def test_only_a_parent_of_the_family_that_was_asked_saves(school):
    s = school
    _refused(s, "42501", "child", PARTS["child"])  # not asked yet
    _ask(s)
    _refused(s, "42501", "child", PARTS["child"], parent=s["stranger"])
    assert _save(s, "child", PARTS["child"])
    got = _one(s["c"], "select * from pii.parent_joining_form(%s, %s)", s["stranger"], s["kid"])
    assert got is None  # another family's parent reads nothing


def test_answers_are_checked_against_the_schools_questions(school):
    s = school
    _ask(s)
    _refused(s, "22023", "child", {**PARTS["child"], "aadhaar": "1234"})  # no such question
    _refused(s, "22023", "child", {**PARTS["child"], "gender": "Other"})  # not an option
    _refused(s, "22023", "health", {**PARTS["health"], "allergic": "yes"})  # yes/no is a boolean
    _refused(s, "22023", "health", {**PARTS["health"], "food_avoid": ["Chocolate"]})  # not an option
    _refused(s, "22023", "contacts", {**PARTS["contacts"], "c1_phone": "call me"})
    _refused(s, "22023", "home", {**PARTS["home"], "pin": "4110"})
    _refused(s, "22023", "home", {**PARTS["home"], "father_email": "not an email"})
    _refused(s, "22023", "nope", {})
    _refused(
        s, "23514", "child", {k: v for k, v in PARTS["child"].items() if k != "born_in"}
    )  # needed answer missing
    _refused(s, "23514", "health", {**PARTS["health"], "allergy": "  "})  # a yes asks for its detail
    assert _rows(s, "part") == 0
    assert _save(s, "health", {**PARTS["health"], "allergic": False, "allergy": ""})  # a no needs none


def test_a_later_save_supersedes_and_the_same_save_writes_nothing(school):
    s = school
    _ask(s)
    first = _save(s, "health", PARTS["health"])
    assert _save(s, "health", PARTS["health"]) == first
    assert _rows(s, "part") == 1
    second = _save(s, "health", {**PARTS["health"], "blood_group": "O+"})
    assert second != first
    assert (
        _one(s["c"], "select supersedes from pii.joining_form where id = %s", second)["supersedes"] == first
    )
    form = _one(s["c"], "select * from pii.parent_joining_form(%s, %s)", s["mum"], s["kid"])
    assert form["parts"]["health"]["answers"]["blood_group"] == "O+"
    assert form["first_name"] == "Madekid" and form["asked_at"] is not None


def test_signed_only_once_every_needed_part_is_saved(school):
    s = school
    _ask(s)
    for part in ("child", "health", "growing", "contacts"):
        _save(s, part, PARTS[part])
    _refused(s, "23514", "sign", {"name": "Made Upmum"})  # home is still missing
    _save(s, "home", PARTS["home"])
    _refused(s, "22023", "sign", {"name": " "})
    assert _save(s, "sign", {"name": "Made Upmum"})  # 'about' is optional
    form = _one(s["c"], "select * from pii.parent_joining_form(%s, %s)", s["mum"], s["kid"])
    assert form["signed_name"] == "Made Upmum"


def _staff_read(s, role):
    person = rows.a_person(s["c"], f"{role}-{uuid.uuid4().hex[:6]}@joining.test", "Made Staff", role)
    rows.asking_as(s["c"], person)
    return {
        r["part"] for r in s["c"].execute("select * from public.joining_form_of(%s, 'a test')", (s["kid"],))
    }


def test_staff_read_each_part_by_its_right_and_every_read_is_logged(school):
    s = school
    _ask(s)
    for part in PARTS:
        _save(s, part, PARTS[part])
    _save(s, "sign", {"name": "Made Upmum"})
    assert _staff_read(s, "subject_educator") == {
        "child",
        "health",
        "contacts",
        None,
    }  # None: the signature row
    assert _staff_read(s, "class_teacher") == {"child", "health", "contacts", "growing", None}
    assert _staff_read(s, "office") == {"child", "health", "contacts", "home", None}
    assert _staff_read(s, "coordinator") == {"child", "health", "contacts", "growing", "home", None}
    logged = _one(
        s["c"],
        "select count(*) as n from access_log where child_id = %s and action = 'read_joining_form'",
        s["kid"],
    )["n"]
    assert logged == 4


def test_the_office_sees_dates_and_counts_and_asks_but_never_answers(school):
    s = school
    person = rows.a_person(s["c"], f"office-{uuid.uuid4().hex[:6]}@joining.test", "Made Office", "office")
    rows.asking_as(s["c"], person)
    assert _one(s["c"], "select public.joining_form_ask(%s, 'whatsapp') as id", s["kid"])["id"]
    _save(s, "child", PARTS["child"])
    _save(s, "about", {"interests": "Lego"})
    st = _one(s["c"], "select * from public.joining_form_status() where child_id = %s", s["kid"])
    assert st["whatsapp_at"] is not None and st["signed_at"] is None
    assert (st["parts_done"], st["parts_needed"]) == (1, 5)  # the optional part is not counted
    assert "answers" not in st
    teacher = rows.a_person(
        s["c"], f"teacher-{uuid.uuid4().hex[:6]}@joining.test", "Made Teacher", "class_teacher"
    )
    rows.asking_as(s["c"], teacher)
    s["c"].execute("savepoint y")
    with pytest.raises(psycopg.Error) as e:
        s["c"].execute("select * from public.joining_form_status()")
    assert e.value.sqlstate == "42501"
    s["c"].execute("rollback to savepoint y")


def test_home_and_parents_fills_only_a_missing_email_on_the_matching_parent(school):
    s = school
    _ask(s)
    c = s["c"]
    held = _one(c, "select held from pii.parent_joining_form(%s, %s)", s["mum"], s["kid"])["held"]
    assert held["parents"][0]["name"] == "Made Upmum" and held["parents"][0]["relation"] == "mother"
    assert held["parents"][0]["email"] is None and held["languages"] == []
    _save(s, "home", {**PARTS["home"], "mother_email": "mum@example.com", "father_email": "dad@example.com"})
    email = lambda: _one(c, "select email from pii.parent where parent_id = %s", s["mum"])["email"]  # noqa: E731
    assert email() == "mum@example.com"  # the mother's empty email is filled; there is no father to fill
    assert (
        _one(c, "select count(*) as n from parent where family_id = %s", s["fam"])["n"] == 1
    )  # no parent made
    _save(s, "home", {**PARTS["home"], "mother_email": "other@example.com"})
    assert email() == "mum@example.com"  # an email the school holds is never overwritten
    stranger = _one(c, "select email from pii.parent where parent_id = %s", s["stranger"])["email"]
    assert stranger is None  # another family's parent is never touched
