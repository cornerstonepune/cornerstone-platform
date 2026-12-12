"""`POST /admissions/admit` (ADR 0219): a child admitted in the admissions portal lands in the family record by the
children file's own rules. A school made for the test, made-up people, rolled back."""

import os
import uuid
from datetime import date

import pytest
from fastapi.testclient import TestClient

from engine.api import deps
from engine.api.app import app
from engine.api.routes import admissions
from engine.core import db
from engine.family import admit as rules
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

KEY = "admissions-test-key"
BORN = date.today().replace(year=date.today().year - 4, day=1)


def _one(c, sql, *args):
    return c.execute(sql, args).fetchone()["id"]


@pytest.fixture
def school(monkeypatch):
    """This year and next; one family with a mother whose phone is 9000000001 and a son in G2."""
    with db.connect() as c:
        slug = f"adm-{uuid.uuid4().hex[:8]}"
        t = _one(c, "insert into tenant (slug, name) values (%s, 'Admit test') returning id", slug)
        monkeypatch.setenv("TENANT_SLUG", slug)
        this = rows.this_year(c, t)
        nxt = _one(
            c,
            "insert into academic_year (tenant_id, label, starts_on, ends_on) select tenant_id,"
            " to_char(ends_on + 1, 'YYYY') || '-' || to_char(ends_on + 366, 'YY'), ends_on + 1, ends_on + 365"
            " from academic_year where id = %s returning id",
            this,
        )
        labels = {
            r["id"]: r["label"]
            for r in c.execute("select id, label from academic_year where tenant_id = %s", (t,))
        }
        fam = _one(c, "insert into family (tenant_id) values (%s) returning id", t)
        par = _one(
            c,
            "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
            t,
            fam,
        )
        c.execute(
            "insert into pii.parent (tenant_id, parent_id, first_name, last_name, phone)"
            " values (%s, %s, 'Made', 'Upmother', '9000000001')",
            (t, par),
        )
        son = _one(c, "insert into child (tenant_id) values (%s) returning id", t)
        c.execute("select pii.add_child(%s, 'Olderkid', 'Upfamily', %s, 'a test')", (son, date(2018, 5, 4)))
        c.execute(
            "insert into family_child (child_id, tenant_id, family_id) values (%s, %s, %s)", (son, t, fam)
        )
        yield {"c": c, "t": t, "this": this, "next": nxt, "label": labels, "fam": fam, "son": son}
        c.rollback()


def _admission(
    s, *, first="Newkid", last="Upfamily", grade="PG", campus=None, year=None, phone="9111111111", **kw
):
    return rules.Admission(
        first=first,
        last=last,
        birthday=kw.pop("birthday", BORN),
        year=year or s["label"][s["next"]],
        grade=grade,
        campus=campus,
        daycare=kw.pop("daycare", False),
        joins_on=None,
        parents=kw.pop("parents", (rules.Parent("Newmum", "Upfamily", phone, "mum@example.com", "Mother"),)),
    )


def _count(s, sql, *args):
    return s["c"].execute(sql, args).fetchone()["n"]


def test_a_new_family_gets_its_parent_and_child_placed_for_the_year_they_join(school):
    s = school
    got = rules.admit(s["c"], _admission(s), by="admissions: staff@example.com")
    assert got["made"] and got["child"] and got["exceptions"] == []
    assert got["family"] != str(s["fam"])
    assert _count(s, "select count(*) as n from parent where family_id = %s", got["family"]) == 1
    years = (
        s["c"]
        .execute(
            "select academic_year_id, grade_code, intake, set_by from year_programme where child_id = %s",
            (got["child"],),
        )
        .fetchall()
    )
    assert [(y["academic_year_id"], y["grade_code"], y["intake"], y["set_by"]) for y in years] == [
        (s["next"], "PG", "new", "office")
    ]
    assert str(got).find("Newkid") == -1 and str(got).find("9111111111") == -1  # ids and reasons only


def test_a_parent_phone_on_record_joins_that_family_so_siblings_link(school):
    s = school
    mum = rules.Parent("Made", "Upmother", "9000000001", "", "Mother")
    got = rules.admit(s["c"], _admission(s, parents=(mum,)), by="admissions: x")
    assert got["family"] == str(s["fam"]) and got["made"] and got["exceptions"] == []
    assert _count(s, "select count(*) as n from family_child where family_id = %s", s["fam"]) == 2
    assert _count(s, "select count(*) as n from family where tenant_id = %s", s["t"]) == 1


def test_an_existing_family_is_never_given_a_parent_or_email_from_the_portal(school):
    """A stranger's form naming a family's number must not give the stranger's email a parent's sign-in."""
    s = school
    stranger = rules.Parent("Some", "Stranger", "9000000001", "stranger@example.com", "Mother")
    extra = rules.Parent("New", "Dad", "9333333333", "dad@example.com", "Father")
    got = rules.admit(s["c"], _admission(s, parents=(stranger, extra)), by="x")
    assert got["family"] == str(s["fam"])
    assert got["exceptions"] == ["parent_to_confirm", "parent_to_confirm"]
    assert _count(s, "select count(*) as n from parent where family_id = %s", s["fam"]) == 1
    assert (
        _count(
            s,
            "select count(*) as n from pii.parent where email = 'stranger@example.com' or phone = '9333333333'",
        )
        == 0
    )


def test_an_existing_child_is_matched_by_name_and_birthday_never_made_twice(school):
    s = school
    got = rules.admit(
        s["c"],
        _admission(s, first="Olderkid", grade="G3", birthday=date(2018, 5, 4), phone="9000000001"),
        by="x",
    )
    assert got["child"] == str(s["son"]) and not got["made"]
    assert _count(s, "select count(*) as n from child where tenant_id = %s", s["t"]) == 1


def test_a_child_joining_this_year_is_placed_this_year_and_next_by_the_rule(school):
    s = school
    got = rules.admit(s["c"], _admission(s, grade="G1", year=s["label"][s["this"]]), by="x")
    years = {
        y["academic_year_id"]: (y["grade_code"], y["intake"])
        for y in s["c"].execute("select * from year_programme where child_id = %s", (got["child"],))
    }
    assert years == {s["this"]: ("G1", "new"), s["next"]: ("G2", "continuing")}


def test_a_daycare_only_child_is_made_on_neev_with_no_grade(school):
    s = school
    got = rules.admit(s["c"], _admission(s, grade=None, daycare=True), by="x")
    y = (
        s["c"]
        .execute(
            "select grade_code, daycare, campus_id from year_programme where child_id = %s", (got["child"],)
        )
        .fetchone()
    )
    neev = _one(s["c"], "select id from campus where tenant_id = %s and name = 'Neev'", s["t"])
    assert (y["grade_code"], y["daycare"], y["campus_id"]) == (None, True, neev)


@pytest.mark.parametrize(
    ("change", "says"),
    [
        ({"grade": "N"}, "say which campus"),
        ({"grade": "PG", "campus": "Gurukul"}, "does not offer"),
        ({"grade": "G42"}, "no grade"),
        ({"year": "2001-02"}, "not 2001-02"),
        ({"birthday": date(1990, 1, 1)}, "birthday"),
        ({"last": " "}, "first and a last name"),
    ],
)
def test_values_that_are_not_the_schools_are_refused_before_anything_is_written(school, change, says):
    s = school
    before = _count(s, "select count(*) as n from family where tenant_id = %s", s["t"])
    with pytest.raises(rules.Refused, match=says):
        rules.admit(s["c"], _admission(s, **change), by="x")
    assert _count(s, "select count(*) as n from family where tenant_id = %s", s["t"]) == before


def test_the_route_needs_its_own_key_and_hands_a_lead_over_once(school, monkeypatch):
    s = school
    monkeypatch.setenv(admissions.KEY_ENV, KEY)
    monkeypatch.setenv("ENGINE_KEY", "the-engines-key")
    body = {
        "lead": str(uuid.uuid4()),
        "by": "staff@example.com",
        "child": {"first": "Routekid", "last": "Upfamily", "birthday": BORN.isoformat()},
        "year": s["label"][s["next"]],
        "grade": "K2",
        "parents": [{"first": "Routemum", "phone": "9222222222"}],
    }
    app.dependency_overrides[deps.get_conn] = lambda: s["c"]
    try:
        with TestClient(app) as client:
            assert client.post("/admissions/admit", json=body).status_code == 401
            assert (
                client.post(
                    "/admissions/admit", json=body, headers={"X-Engine-Key": "the-engines-key"}
                ).status_code
                == 401
            )
            first = client.post("/admissions/admit", json=body, headers={"X-Admissions-Key": KEY})
            again = client.post("/admissions/admit", json=body, headers={"X-Admissions-Key": KEY})
    finally:
        app.dependency_overrides.clear()
    assert first.status_code == 200 and not first.json()["already"]
    assert again.json() == {**first.json(), "already": True}
    stored = (
        s["c"]
        .execute(
            "select request from flow_run where flow = %s and idempotency_key = %s",
            (admissions.FLOW, body["lead"]),
        )
        .fetchone()
    )
    assert stored["request"] == {"lead": body["lead"]}  # no name or phone kept with the run


def test_an_unset_key_refuses_every_call(monkeypatch):
    monkeypatch.setenv(admissions.KEY_ENV, "")
    with TestClient(app) as client:
        assert client.post("/admissions/admit", json={}, headers={"X-Admissions-Key": ""}).status_code == 500


def test_a_refusal_reaches_the_portal_as_422_with_its_reason(school, monkeypatch):
    s = school
    monkeypatch.setenv(admissions.KEY_ENV, KEY)

    def refuse(*_a, **_k):
        raise rules.Refused("say which campus: N runs at Gurukul, Neev")

    monkeypatch.setattr(rules, "admit", refuse)
    monkeypatch.setattr(admissions, "run_idempotent", lambda conn, t, flow, key, req, fn: (fn(), False))
    body = {
        "lead": "l1",
        "by": "staff@example.com",
        "child": {"first": "A", "last": "B", "birthday": BORN.isoformat()},
        "year": s["label"][s["next"]],
        "grade": "N",
        "parents": [{"first": "C"}],
    }
    app.dependency_overrides[deps.get_conn] = lambda: s["c"]
    try:
        with TestClient(app) as client:
            got = client.post("/admissions/admit", json=body, headers={"X-Admissions-Key": KEY})
    finally:
        app.dependency_overrides.clear()
    assert got.status_code == 422 and "campus" in got.json()["detail"]
