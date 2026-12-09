"""#1360 (`w1_bank/curriculum_signoff.py`, routes `/curriculum/sign-off`): the maths signer signs one grade's Cambridge links and question
tags. Each test works in a transaction that is rolled back, on a grade band of its own (G9) put in config `curriculum.scope` for the test;
the statement words are placeholders."""

import os
import uuid

import pytest
from fastapi.testclient import TestClient

from engine.api import deps
from engine.api.app import app
from engine.core import db, settings
from engine.w1_bank import curriculum_signoff as so
from engine.w1_bank.curriculum_confirm import Refused

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def world():
    with db.connect() as c:
        t = db.one(c, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        subj = db.one(c, "select code from subject where tenant_id = %s order by code limit 1", (t,))["code"]
        pre = uuid.uuid4().hex[:6]

        def person(name: str) -> tuple:
            sid = db.one(
                c,
                "insert into staff (tenant_id, campus_id) select %s, id from campus where tenant_id = %s limit 1 returning id",
                (t, t),
            )["id"]
            email = f"{name}-{pre}@example.org"
            c.execute(
                "insert into pii.staff (tenant_id, staff_id, name, email) values (%s, %s, 'X', %s)",
                (t, sid, email),
            )
            return sid, email

        signer, semail = person("signer")
        other, oemail = person("other")
        settings.put(c, "curriculum.scope", {"subject": subj, "grades": ["G9"]})
        settings.put(c, f"curriculum.signer.{subj}", str(signer))

        def lo(n: int) -> str:
            code = f"LO-S1360-{pre}-{n}"
            c.execute(
                "insert into learning_objective (tenant_id, code, band, subject, unit, title, signal, subject_code)"
                " values (%s, %s, 'G9', 'x', 'x', 'x', 'Foundational', %s)",
                (t, code, subj),
            )
            return code

        a, b, nocode = lo(1), lo(2), lo(3)
        for n in (1, 2):
            c.execute(
                "insert into framework_statement (tenant_id, framework_code, code, kind, level_code, text)"
                " values (%s, 'CS-PROFILE', %s, 'learning_objective', 'Stage 2', 'placeholder words')",
                (t, f"S1360-{pre}-{n}"),
            )
        st1, st2 = f"S1360-{pre}-1", f"S1360-{pre}-2"
        for code, st in ((a, st1), (b, st1), (b, st2)):
            c.execute(
                "insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, source)"
                " values (%s, %s, 'CS-PROFILE', %s, 'partly_meets', 'machine')",
                (t, code, st),
            )
        # three kinds of question: checked and sent_back in this grade, one checked in a grade of another subject
        kinds = {}
        for name, status, code in (("ck", "checked", a), ("sb", "sent_back", a), ("dr", "draft", b)):
            kinds[name] = (f"SS-{pre}-{name}", "tpl")
            c.execute(
                "insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by, checked_by)"
                " values (%s, %s, 'tpl', %s, %s, 'code:shortlist', %s)",
                (t, kinds[name][0], code, status, "skill.checker" if status != "draft" else None),
            )
        yield (
            c,
            {
                "t": t,
                "subj": subj,
                "signer": signer,
                "semail": semail,
                "other": other,
                "oemail": oemail,
                "a": a,
                "b": b,
                "nocode": nocode,
                "st1": st1,
                "st2": st2,
                "kinds": kinds,
            },
        )
        c.rollback()


def _status(c, kind):
    return c.execute(
        "select status, signed_by from question_objective where skill_set_code = %s", (kind[0],)
    ).fetchone()


def test_sign_promotes_the_grades_checked_kinds_and_machine_links_and_nothing_else(world):
    c, w = world
    out = so.sign(c, w["signer"], w["semail"], "G9")
    assert out["links"] == 3 and out["tags"] == 1
    assert _status(c, w["kinds"]["ck"]) == {"status": "live", "signed_by": w["signer"]}
    assert _status(c, w["kinds"]["sb"])["status"] == "sent_back"  # waits for the signer's pick
    assert _status(c, w["kinds"]["dr"])["status"] == "draft"
    srcs = {
        r["source"] for r in c.execute("select source from objective_statement where lo_code = %s", (w["a"],))
    }
    assert srcs == {"person"}


def test_sign_is_idempotent(world):
    c, w = world
    so.sign(c, w["signer"], w["semail"], "G9")
    again = so.sign(c, w["signer"], w["semail"], "G9")
    assert again == {"links": 0, "tags": 0, "changed": 0}


def test_anyone_but_the_named_signer_is_refused_and_nothing_changes(world):
    c, w = world
    with pytest.raises(Refused) as no:
        so.sign(c, w["other"], w["oemail"], "G9")
    assert no.value.status == 409
    assert _status(c, w["kinds"]["ck"])["status"] == "checked"
    with pytest.raises(Refused):
        so.answer(
            c,
            w["other"],
            w["oemail"],
            "G9",
            "wrong",
            {"lo": w["a"], "framework": "CS-PROFILE", "statement": w["st1"]},
        )


def test_a_grade_outside_the_scope_is_refused(world):
    c, w = world
    with pytest.raises(Refused) as no:
        so.sign(c, w["signer"], w["semail"], "G8")
    assert no.value.status == 422


def test_not_quite_deletes_only_that_machine_link_and_logs_it(world):
    c, w = world
    so.answer(
        c,
        w["signer"],
        w["semail"],
        "G9",
        "wrong",
        {"lo": w["b"], "framework": "CS-PROFILE", "statement": w["st1"]},
    )
    left = {
        (r["lo_code"], r["statement_code"])
        for r in c.execute(
            "select lo_code, statement_code from objective_statement where lo_code = any(%s)",
            ([w["a"], w["b"]],),
        )
    }
    assert left == {(w["a"], w["st1"]), (w["b"], w["st2"])}
    logged = c.execute(
        "select decision, reason from approval where target like %s", (f"G9~{w['subj']}~wrong:{w['b']}%",)
    ).fetchall()
    assert [r["decision"] for r in logged] == ["sent_back"] and logged[0]["reason"]
    with pytest.raises(Refused):  # a second time: nothing is there
        so.answer(
            c,
            w["signer"],
            w["semail"],
            "G9",
            "wrong",
            {"lo": w["b"], "framework": "CS-PROFILE", "statement": w["st1"]},
        )


def test_fine_makes_the_link_the_persons_and_the_schools_own_writes_a_reason(world):
    c, w = world
    so.answer(
        c,
        w["signer"],
        w["semail"],
        "G9",
        "fine",
        {"lo": w["a"], "framework": "CS-PROFILE", "statement": w["st1"]},
    )
    assert (
        c.execute("select source from objective_statement where lo_code = %s", (w["a"],)).fetchone()["source"]
        == "person"
    )
    so.answer(c, w["signer"], w["semail"], "G9", "school_own", {"lo": w["nocode"]})
    assert settings.config(c, f"curriculum.no_statement.{w['nocode']}")


def test_the_route_refuses_a_non_signer_with_a_plain_409(world, monkeypatch):
    c, w = world
    monkeypatch.setenv("ENGINE_KEY", "k")
    h = {"X-Engine-Key": "k"}
    app.dependency_overrides[deps.get_conn] = lambda: c
    try:
        with TestClient(app) as http:
            no = http.post("/curriculum/sign-off", headers=h, json={"actor": w["oemail"], "grade": "G9"})
            assert no.status_code == 409 and "signer" in no.json()["detail"]
            ok = http.post("/curriculum/sign-off", headers=h, json={"actor": w["semail"], "grade": "G9"})
            assert ok.status_code == 200 and ok.json()["tags"] == 1
    finally:
        app.dependency_overrides.clear()


def test_another_schools_identical_link_and_config_are_never_touched(world):
    c, w = world
    t2 = db.one(
        c,
        "insert into tenant (slug, name) values (%s, 'Other school') returning id",
        (f"other-{uuid.uuid4().hex[:8]}",),
    )["id"]
    c.execute("insert into subject (tenant_id, code, name) values (%s, %s, 'x')", (t2, w["subj"]))
    c.execute(
        "insert into learning_objective (tenant_id, code, band, subject, unit, title, signal, subject_code)"
        " values (%s, %s, 'G9', 'x', 'x', 'x', 'Foundational', %s)",
        (t2, w["b"], w["subj"]),
    )
    c.execute(
        "insert into framework (tenant_id, code, name, publisher, kind) values (%s, 'CS-PROFILE', 'x', 'x', 'school')",
        (t2,),
    )
    c.execute(
        "insert into framework_statement (tenant_id, framework_code, code, kind, level_code, text)"
        " values (%s, 'CS-PROFILE', %s, 'learning_objective', 'Stage 2', 'placeholder words')",
        (t2, w["st1"]),
    )
    c.execute(
        "insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, source)"
        " values (%s, %s, 'CS-PROFILE', %s, 'partly_meets', 'machine')",
        (t2, w["b"], w["st1"]),
    )
    ref = {"lo": w["b"], "framework": "CS-PROFILE", "statement": w["st1"]}
    so.answer(c, w["signer"], w["semail"], "G9", "wrong", ref)
    so.answer(c, w["signer"], w["semail"], "G9", "school_own", {"lo": w["b"]})
    left = c.execute(
        "select source from objective_statement where tenant_id = %s and lo_code = %s", (t2, w["b"])
    ).fetchall()
    assert [r["source"] for r in left] == ["machine"]
    assert settings.config(c, f"curriculum.no_statement.{w['b']}", tenant=t2) is None
    assert settings.config(c, f"curriculum.no_statement.{w['b']}", tenant=w["t"])
