"""One curriculum's run in the Studio (ADR 0211, #1392): `GET /studio/builds/{id}` answers with the build's chain, each
step with its real outputs per tab (answers, mappings, prompt, fixes); `POST /studio/fixes` keeps one person's fix to a
step's answer or mapping, changing the real row and adding one row to the fix log in one transaction, and the step's
"AI kept as is" share drops by it. Both refuse a person without the `curriculum` right. The website's calls run on the
test's own transaction, rolled back; the rows are tests/studio_rows.py's."""

import os

import pytest
from fastapi.testclient import TestClient

from engine.api import deps
from engine.api.app import app
from engine.core import db, settings
from engine.core.staff_write import grant
from tests import rows, studio_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
KEY = "test-engine-key"
H = {"X-Engine-Key": KEY}


@pytest.fixture
def engine(monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", KEY)
    with db.connect() as conn:
        app.dependency_overrides[deps.get_conn] = lambda: conn
        try:
            with TestClient(app) as client:
                yield client, conn
        finally:
            app.dependency_overrides.clear()
            conn.rollback()


def _lead(conn, role="curriculum_lead"):
    sid, email = rows.a_member_of_staff(conn)
    grant(conn, rows.tenant(conn), sid, role, settings.school_today(conn), "test")
    return email


def _step(client, email, build, key):
    got = client.get(f"/studio/builds/{build}", headers=H, params={"actor": email})
    assert got.status_code == 200, got.text
    return next(s for s in got.json()["build"]["steps"] if s["key"] == key)


def test_step_3_answers_are_the_grades_objectives_each_beside_the_old_name_educators_taught_it_by(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    studio_rows.an_old_name(conn, "TST-LO-1", "2-digit + 2-digit")
    answers = _step(client, _lead(conn), made["id"], "objectives")["answers"]
    assert [(a["code"], a["wording"], a["old_names"]) for a in answers] == [
        ("TST-LO-1", "the child can", ["2-digit + 2-digit"]),
        ("TST-LO-2", "the child can", []),
        ("TST-LO-3", "the child can", []),
    ]


def _fix(client, email, build, step, kind, key, change):
    return client.post(
        "/studio/fixes",
        headers=H,
        json={"actor": email, "build": build, "step": step, "kind": kind, "key": key, "change": change},
    )


def test_rewording_an_objective_changes_its_wording_and_step_3_keeps_one_of_its_two_machine_objectives_as_is(
    engine,
):
    client, conn = engine
    made = studio_rows.a_build(conn)
    lead = _lead(conn)
    assert _step(client, lead, made["id"], "objectives")["accuracy"] == 1.0
    got = _fix(
        client, lead, made["id"], "objectives", "answer", "TST-LO-1", {"wording": "adds two 2-digit numbers"}
    )
    assert got.status_code == 200, got.text
    step = _step(client, lead, made["id"], "objectives")
    assert step["answers"][0]["wording"] == "adds two 2-digit numbers"
    assert step["accuracy"] == 0.5


def test_step_3s_fix_log_says_who_fixed_which_objective_and_its_wording_before_and_after(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    sid, lead = rows.a_member_of_staff(conn)
    grant(conn, rows.tenant(conn), sid, "curriculum_lead", settings.school_today(conn), "test")
    _fix(client, lead, made["id"], "objectives", "answer", "TST-LO-2", {"wording": "orders numbers to 1000"})
    fixes = _step(client, lead, made["id"], "objectives")["fixes"]
    assert [(f["key"], f["kind"], f["by"], f["before"], f["after"]) for f in fixes] == [
        ("TST-LO-2", "answer", str(sid), {"wording": "the child can"}, {"wording": "orders numbers to 1000"})
    ]
    assert fixes[0]["at"]


def test_step_4_mappings_are_each_objectives_framework_links_with_their_fit_and_the_objectives_old_name(
    engine,
):
    client, conn = engine
    made = studio_rows.a_build(conn)
    studio_rows.an_old_name(conn, "TST-LO-2", "Comparing numbers")
    maps = _step(client, _lead(conn), made["id"], "link")["mappings"]
    assert [(m["key"], m["lo"], m["old_names"], m["statement"], m["fit"]) for m in maps] == [
        (made["links"][0], "TST-LO-1", [], "S1", "meets"),
        (made["links"][1], "TST-LO-2", ["Comparing numbers"], "S2", "meets"),
    ]


def test_removing_a_link_takes_it_off_the_objective_and_step_4_kept_one_of_its_two_links_as_is(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    lead = _lead(conn)
    got = _fix(client, lead, made["id"], "link", "mapping", made["links"][0], {"action": "remove"})
    assert got.status_code == 200, got.text
    step = _step(client, lead, made["id"], "link")
    assert [m["key"] for m in step["mappings"]] == [made["links"][1]]
    assert step["accuracy"] == 0.5


def test_changing_a_link_points_the_objective_at_another_statement_as_a_persons_link(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    lead = _lead(conn)
    change = {"action": "change", "statement": "S3", "fit": "partly_meets"}
    assert _fix(client, lead, made["id"], "link", "mapping", made["links"][0], change).status_code == 200
    step = _step(client, lead, made["id"], "link")
    assert [(m["lo"], m["statement"], m["fit"], m["source"]) for m in step["mappings"]] == [
        ("TST-LO-1", "S3", "partly_meets", "person"),
        ("TST-LO-2", "S2", "meets", "machine"),
    ]
    assert step["accuracy"] == 0.5


def test_keeping_a_link_is_logged_and_leaves_step_4_at_all_kept_and_adding_one_is_not_a_machine_row(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    lead = _lead(conn)
    assert (
        _fix(client, lead, made["id"], "link", "mapping", made["links"][1], {"action": "keep"}).status_code
        == 200
    )
    add = {"action": "add", "lo": "TST-LO-3", "statement": "S1", "fit": "extends"}
    assert _fix(client, lead, made["id"], "link", "mapping", "TST-LO-3", add).status_code == 200
    step = _step(client, lead, made["id"], "link")
    assert [(m["lo"], m["statement"], m["source"]) for m in step["mappings"]][-1] == (
        "TST-LO-3",
        "S1",
        "person",
    )
    assert len(step["fixes"]) == 2
    assert step["accuracy"] == 1.0


def test_a_fix_to_a_row_not_in_the_build_is_refused_and_changes_nothing(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    lead = _lead(conn)
    other = conn.execute(
        "select code from learning_objective where tenant_id = %s and band <> 'G9' and not retired limit 1",
        (rows.tenant(conn),),
    ).fetchone()["code"]
    got = _fix(client, lead, made["id"], "objectives", "answer", other, {"wording": "not this build's"})
    assert got.status_code == 404
    gone = _fix(
        client, lead, made["id"], "link", "mapping", "TST-LO-1/TST-STUDIO-FW/S9", {"action": "remove"}
    )
    assert gone.status_code == 404
    assert _step(client, lead, made["id"], "objectives")["fixes"] == []
    assert _step(client, lead, made["id"], "link")["fixes"] == []


def test_a_link_added_from_another_grades_objective_is_refused(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    lead = _lead(conn)
    other = conn.execute(
        "select code from learning_objective where tenant_id = %s and band <> 'G9' and not retired limit 1",
        (rows.tenant(conn),),
    ).fetchone()["code"]
    add = {"action": "add", "lo": other, "statement": "S1", "fit": "meets"}
    assert _fix(client, lead, made["id"], "link", "mapping", other, add).status_code == 404


def test_a_fix_is_refused_to_the_office_which_holds_no_curriculum_right(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    office = _lead(conn, "office")
    got = _fix(client, office, made["id"], "objectives", "answer", "TST-LO-1", {"wording": "x"})
    assert got.status_code == 403
    assert _step(client, _lead(conn), made["id"], "objectives")["answers"][0]["wording"] == "the child can"


def test_moving_an_objective_to_another_unit_places_it_there_and_logs_the_fix_against_the_objective(engine):
    """S10: the fix is the moved objective's (learning_objective, its code), once, whichever unit it left."""
    client, conn = engine
    made = studio_rows.a_build(conn)
    studio_rows.placed(conn, "TST-LO-1", "TST-U1", 1)
    studio_rows.placed(conn, "TST-LO-2", "TST-U1", 2)
    _a_unit(conn)
    lead = _lead(conn)
    before = _step(client, lead, made["id"], "units")["mappings"]
    assert [(m["lo"], m["unit"]) for m in before] == [
        ("TST-LO-1", "TST-U1"),
        ("TST-LO-2", "TST-U1"),
        ("TST-LO-3", None),
    ]
    got = _fix(client, lead, made["id"], "units", "mapping", "TST-LO-2", {"unit": "TST-U3"})
    assert got.status_code == 200, got.text
    step = _step(client, lead, made["id"], "units")
    assert [(m["lo"], m["unit"]) for m in step["mappings"]][:2] == [
        ("TST-LO-1", "TST-U1"),
        ("TST-LO-2", "TST-U3"),
    ]
    assert [(f["table"], f["key"]) for f in step["fixes"]] == [("learning_objective", "TST-LO-2")]
    assert step.get("accuracy") is None  # step 5 is code: a move is logged, no AI-kept share (S8)


def test_a_move_into_or_out_of_a_signed_unit_is_refused_in_plain_words(engine):
    """S10: TST-U2 is signed: nothing moves into it or out of it until it is sent back."""
    client, conn = engine
    made = studio_rows.a_build(conn)
    conn.execute(
        "insert into grade (tenant_id, code, name, ord) values (%s, %s, 'Grade 9', 909) on conflict do nothing",
        (rows.tenant(conn), studio_rows.GRADE),
    )
    conn.execute("update curriculum_unit set title = 'Numbers to 1000' where code = 'TST-U2'")
    studio_rows.placed(conn, "TST-LO-1", "TST-U1", 1)
    studio_rows.placed(conn, "TST-LO-3", "TST-U2", 1)
    lead = _lead(conn)
    into = _fix(client, lead, made["id"], "units", "mapping", "TST-LO-1", {"unit": "TST-U2"})
    out = _fix(client, lead, made["id"], "units", "mapping", "TST-LO-3", {"unit": "TST-U1"})
    words = "Grade 9 unit 'Numbers to 1000' is signed; send it back before moving objectives."
    assert (into.status_code, into.json()["detail"]) == (409, words)
    assert (out.status_code, out.json()["detail"]) == (409, words)
    assert [(m["lo"], m["unit"]) for m in _step(client, lead, made["id"], "units")["mappings"]] == [
        ("TST-LO-1", "TST-U1"),
        ("TST-LO-2", None),
        ("TST-LO-3", "TST-U2"),
    ]


def test_step_6_answers_list_each_lesson_with_how_it_opens_its_minutes_and_its_status(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    answers = _step(client, _lead(conn), made["id"], "lessons")["answers"]
    assert [
        (a["code"], a["lo"], a["opens_with"], a["minutes"], a["status"], a["pre_educator"]) for a in answers
    ] == [
        ("TST-L1", "TST-LO-1", "game", 30, "draft", False),
        ("TST-L2", "TST-LO-2", "game", 30, "checked", False),
        ("TST-L3", "TST-LO-3", "game", 30, "live", True),
    ]


def test_a_steps_prompt_tab_reads_its_purposes_active_version_and_its_words_and_a_code_step_has_none(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    conn.execute(
        "update prompt set active = false where tenant_id = %s and purpose = 'skill.learning-objective'",
        (rows.tenant(conn),),
    )
    conn.execute(
        "insert into prompt (tenant_id, purpose, version, text, model, json_schema, active, subject)"
        " values (%s, 'skill.learning-objective', 99, 'You write objectives (a test sheet).', 'm', '{}', true, 'NUM')",
        (rows.tenant(conn),),
    )
    lead = _lead(conn)
    prompt = _step(client, lead, made["id"], "objectives")["prompt"]
    assert (prompt["purpose"], prompt["version"], prompt["active"], prompt["text"]) == (
        "skill.learning-objective",
        99,
        True,
        "You write objectives (a test sheet).",
    )
    assert _step(client, lead, made["id"], "units")["prompt"] is None


def test_step_1_answers_are_the_statements_read_at_the_grades_levels_and_step_5s_the_units(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    lead = _lead(conn)
    read = _step(client, lead, made["id"], "read")["answers"]
    assert [(a["code"], a["level"]) for a in read] == [("S1", "Stage X"), ("S2", "Stage X")]
    units = _step(client, lead, made["id"], "units")["answers"]
    assert [(u["code"], u["status"]) for u in units] == [("TST-U1", "checked"), ("TST-U2", "signed")]


def test_one_build_is_refused_to_the_office(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    got = client.get(f"/studio/builds/{made['id']}", headers=H, params={"actor": _lead(conn, "office")})
    assert got.status_code == 403
    assert "build" not in got.json()


def _a_unit(conn, code="TST-U3", status="draft"):
    """Another unit of the build, made by step 5's code (`code:units v2`)."""
    conn.execute(
        "insert into curriculum_unit (tenant_id, code, subject_code, grade, ord, title, status, made_by)"
        " values (%s, %s, %s, %s, 3, 'Numbers to 1000', %s, 'code:units v2')",
        (rows.tenant(conn), code, studio_rows.SUBJECT, studio_rows.GRADE, status),
    )


def test_a_fix_keeps_the_version_that_made_the_row_not_the_one_live_now(engine):
    """S5: the fix log names what made the original row, from the row's own maker: a unit placing (its unit's
    `made_by`); an objective keeps no maker, so none, even with a prompt live now."""
    client, conn = engine
    made = studio_rows.a_build(conn)
    t = rows.tenant(conn)
    conn.execute(
        "insert into prompt (tenant_id, purpose, version, text, model, json_schema, active, subject)"
        " values (%s, 'skill.learning-objective', 98, 'x', 'm', '{}', false, 'NUM')",
        (t,),
    )
    conn.execute(
        "update prompt set active = (version = 98) where tenant_id = %s and purpose = 'skill.learning-objective'",
        (t,),
    )
    studio_rows.placed(conn, "TST-LO-1", "TST-U1", 1)
    _a_unit(conn)
    lead = _lead(conn)
    _fix(client, lead, made["id"], "objectives", "answer", "TST-LO-1", {"wording": "y"})
    _fix(client, lead, made["id"], "units", "mapping", "TST-LO-1", {"unit": "TST-U3"})
    assert [f["prompt_version"] for f in _step(client, lead, made["id"], "objectives")["fixes"]] == [None]
    assert [f["prompt_version"] for f in _step(client, lead, made["id"], "units")["fixes"]] == [
        "code:units v1"
    ]


def test_a_fix_to_a_build_the_school_lacks_or_to_a_step_that_takes_no_such_fix_is_refused(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    lead = _lead(conn)
    nobuild = "00000000-0000-0000-0000-000000000000"
    assert (
        _fix(client, lead, nobuild, "objectives", "answer", "TST-LO-1", {"wording": "x"}).status_code == 404
    )
    assert _fix(client, lead, made["id"], "read", "answer", "S1", {"wording": "x"}).status_code == 400


def test_an_objective_with_no_question_link_yet_shows_the_skill_set_its_own_skill_links_reach(engine):
    """S7: the old name is also read through the objective's own links to skills; none is none (the page says "—")."""
    client, conn = engine
    made = studio_rows.a_build(conn)
    studio_rows.an_old_name_by_its_skills(conn, "TST-LO-2", "Place value to 1000")
    lead = _lead(conn)
    answers = {a["code"]: a["old_names"] for a in _step(client, lead, made["id"], "objectives")["answers"]}
    assert (answers["TST-LO-2"], answers["TST-LO-3"]) == (["Place value to 1000"], [])
    links = {m["lo"]: m["old_names"] for m in _step(client, lead, made["id"], "link")["mappings"]}
    assert links["TST-LO-2"] == ["Place value to 1000"]


@pytest.mark.parametrize(
    ("step", "key", "change"),
    [
        ("objectives", "TST-LO-1", {}),
        ("objectives", "TST-LO-1", {"wording": "  "}),
        ("link", "LINK", {"action": "change"}),
        ("link", "LINK", {"action": "change", "statement": "S2", "fit": "loosely"}),
        ("link", "LINK", {"action": "add", "statement": "S2", "fit": "meets"}),
        ("link", "LINK", {"action": "shuffle"}),
        ("units", "TST-LO-1", {"place": "TST-U1"}),
    ],
)
def test_a_fix_with_a_change_that_is_not_well_formed_is_refused_in_words_and_changes_nothing(
    engine, step, key, change
):
    client, conn = engine
    made = studio_rows.a_build(conn)
    key = made["links"][0] if key == "LINK" else key
    got = _fix(
        client, _lead(conn), made["id"], step, "answer" if step == "objectives" else "mapping", key, change
    )
    assert got.status_code == 400, got.text
    assert isinstance(got.json()["detail"], str)
    assert (
        conn.execute(
            "select count(*) as n from curriculum_fix where build_id = %s", (made["id"],)
        ).fetchone()["n"]
        == 0
    )
