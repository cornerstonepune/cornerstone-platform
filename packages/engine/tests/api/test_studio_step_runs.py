"""Running a step of a curriculum in the Studio (ADR 0211, #1393): `GET /studio/builds/{id}/steps/{key}/estimate` prices a
step by code before anything is spent (a code step costs nothing); `POST /studio/runs` starts one step of one build, or only
some of its rows, as a `flow_run` worked in the background by the same engine functions the `curriculum run` workflow calls;
`POST /studio/runs/{id}/pause` stops it between items; `GET /studio/builds/{id}` shows each step's latest run. The model is
faked at its adapter (`llm.generate`); the website's calls and the background work share the test's transaction, rolled
back. The rows are tests/studio_rows.py's."""

import json
import os
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient

from engine.adapters import llm
from engine.api import deps
from engine.api.app import app
from engine.core import db, settings
from engine.core.staff_write import grant
from tests import rows, studio_rows
from tests.test_curriculum_lessons import PASS, fail, good

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
KEY = "test-engine-key"
H = {"X-Engine-Key": KEY}


@pytest.fixture
def engine(monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", KEY)
    with db.connect() as conn:

        class Shared:
            """The background work's own connection is the test's transaction: a commit keeps nothing past the test
            but marks a savepoint, and a rollback goes back to the last one, as a real one goes back to the last commit."""

            def __getattr__(self, name):
                return getattr(conn, name)

            def commit(self):
                conn.execute("savepoint studio_work")

            def rollback(self):
                conn.execute("rollback to savepoint studio_work")

        def shared():
            conn.execute("savepoint studio_work")
            yield Shared()

        monkeypatch.setattr(db, "connect", contextmanager(shared))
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


def _in_scope(conn):
    """The build's grade is in the school's curriculum scope, as maths G1-G4 are."""
    conn.execute(
        "update config set value = jsonb_set(value, '{grades}', (value -> 'grades') || %s::jsonb)"
        " where tenant_id = %s and key = 'curriculum.scope'",
        (json.dumps([studio_rows.GRADE]), rows.tenant(conn)),
    )


def _estimate(client, email, build, step, **params):
    return client.get(
        f"/studio/builds/{build}/steps/{step}/estimate", headers=H, params={"actor": email, **params}
    )


def test_ordering_into_units_is_code_and_its_estimate_is_nothing(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    got = _estimate(client, _lead(conn), made["id"], "units")
    assert got.status_code == 200, got.text
    assert got.json()["estimate"]["rupees"] == 0
    assert got.json()["estimate"]["items"] == 3  # the three live objectives with no unit yet


def _priced(conn, inr=3):
    """Every model a call costs `inr` rupees, as measured."""
    conn.execute(
        "insert into config (tenant_id, key, value) values (%s, 'skill.measured_inr_per_call', %s)"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (
            rows.tenant(conn),
            json.dumps({m: inr for m in ("claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-4-5")}),
        ),
    )


def _waiting_for_a_lesson(conn, *codes):
    """Objectives of the build placed in unit TST-U1 with no lesson yet."""
    for i, code in enumerate(codes, 5):
        conn.execute(
            "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source,"
            " unit_code, unit_ord) values (%s, %s, %s, 'Maths', %s, 'u', 'adds two numbers', 's', 'machine', 'TST-U1', %s)",
            (rows.tenant(conn), code, studio_rows.GRADE, studio_rows.SUBJECT, i),
        )


def test_lessons_are_priced_by_code_a_maker_and_a_checker_call_each_with_the_one_retry_as_the_worst(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _priced(conn, 3)
    _waiting_for_a_lesson(conn, "TST-LO-5", "TST-LO-6")
    got = _estimate(client, _lead(conn), made["id"], "lessons")
    assert got.status_code == 200, got.text
    assert {k: got.json()["estimate"][k] for k in ("items", "rupees", "worst_rupees")} == {
        "items": 2,
        "rupees": 12,
        "worst_rupees": 24,
    }


def _start(client, email, build, step, only=None):
    return client.post(
        "/studio/runs", headers=H, json={"actor": email, "build": build, "step": step, "only": only or []}
    )


def _step(client, email, build, key):
    got = client.get(f"/studio/builds/{build}", headers=H, params={"actor": email})
    assert got.status_code == 200, got.text
    return next(s for s in got.json()["build"]["steps"] if s["key"] == key)


def test_starting_step_5_places_the_grades_objectives_in_the_background_and_the_step_shows_its_run_done(
    engine,
):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    lead = _lead(conn)
    assert _step(client, lead, made["id"], "units")["count"] == 2
    got = _start(client, lead, made["id"], "units")
    assert got.status_code == 202, got.text
    step = _step(client, lead, made["id"], "units")
    assert step["count"] == 3  # one new unit, from the objectives' heading
    assert (step["run"]["id"], step["run"]["state"], step["run"]["done"]) == (got.json()["run"], "done", 3)


def model(monkeypatch, refuse=(), during=None):
    """The model, faked at its adapter: a lesson that meets the skill for each objective, passed by the checker unless
    its objective is in `refuse`; `during(about)` runs as each objective's lesson is asked for. Returns what was asked."""
    asked: list[tuple[str, str]] = []

    def generate(conn, purpose, variables, version=None, stage=None, about="", **_):
        asked.append((about, purpose))
        if purpose == "statement_match":  # step 4: every statement meets the build's third objective
            return {
                "matches": [
                    {"objective_code": "TST-LO-3", "relation": "meets", "confidence": 0.9, "reason": "r"}
                ]
            }
        if purpose == "skill.question-objective.validate":
            return PASS
        if purpose.endswith(".validate"):
            return fail("the doing runs long") if about in refuse else PASS
        if during:
            during(about)
        return good(lo=about)

    monkeypatch.setattr(llm, "generate", generate)
    return asked


def test_starting_step_6_writes_a_checked_lesson_for_each_objective_waiting_and_the_run_counts_them(
    engine, monkeypatch
):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _waiting_for_a_lesson(conn, "TST-LO-5", "TST-LO-6")
    model(monkeypatch)
    lead = _lead(conn)
    got = _start(client, lead, made["id"], "lessons")
    assert got.status_code == 202, got.text
    step = _step(client, lead, made["id"], "lessons")
    assert {a["lo"]: a["status"] for a in step["answers"] if a["lo"] in ("TST-LO-5", "TST-LO-6")} == {
        "TST-LO-5": "checked",
        "TST-LO-6": "checked",
    }
    assert (step["run"]["state"], step["run"]["done"]) == ("done", 2)


def _running(conn, build, step):
    return conn.execute(
        "select id::text from flow_run where flow = 'curriculum.studio' and status = 'running'"
        " and request ->> 'build' = %s and request ->> 'step' = %s",
        (build, step),
    ).fetchone()["id"]


def test_pausing_a_running_step_stops_it_after_the_item_in_hand_and_the_step_shows_it_paused(
    engine, monkeypatch
):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _waiting_for_a_lesson(conn, "TST-LO-5", "TST-LO-6")
    lead = _lead(conn)
    paused = []

    def pause(about):
        if not paused:  # the lead presses Pause while the first lesson is being written
            run = _running(conn, made["id"], "lessons")
            paused.append(
                client.post(f"/studio/runs/{run}/pause", headers=H, json={"actor": lead}).status_code
            )

    model(monkeypatch, during=pause)
    _start(client, lead, made["id"], "lessons")
    assert paused == [200]
    step = _step(client, lead, made["id"], "lessons")
    assert [a["lo"] for a in step["answers"] if a["lo"] in ("TST-LO-5", "TST-LO-6")] == ["TST-LO-5"]
    assert (step["run"]["state"], step["run"]["done"]) == ("paused", 1)


def test_a_second_start_of_a_step_already_running_is_refused_and_a_later_one_runs(engine, monkeypatch):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _waiting_for_a_lesson(conn, "TST-LO-5")
    lead = _lead(conn)
    second = []

    def again(about):
        if not second:  # the lead presses Start again while the lesson is being written
            second.append(_start(client, lead, made["id"], "lessons").status_code)

    model(monkeypatch, during=again)
    _start(client, lead, made["id"], "lessons")
    assert second == [409]
    assert _start(client, lead, made["id"], "lessons").status_code == 202  # the first has finished


def test_a_run_the_model_fails_ends_in_error_saying_why_and_the_step_can_be_started_again(
    engine, monkeypatch
):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _waiting_for_a_lesson(conn, "TST-LO-5")
    lead = _lead(conn)

    def down(*a, **k):
        raise llm.LLMError("the model is unavailable")

    monkeypatch.setattr(llm, "generate", down)
    _start(client, lead, made["id"], "lessons")
    run = _step(client, lead, made["id"], "lessons")["run"]
    assert run["state"] == "error" and "the model is unavailable" in run["error"]
    assert _start(client, lead, made["id"], "lessons").status_code == 202


def test_an_objective_whose_lesson_the_checker_refused_is_listed_with_the_checkers_reason(
    engine, monkeypatch
):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _waiting_for_a_lesson(conn, "TST-LO-5", "TST-LO-6")
    model(monkeypatch, refuse={"TST-LO-5"})
    lead = _lead(conn)
    _start(client, lead, made["id"], "lessons")
    refused = _step(client, lead, made["id"], "lessons")["refused"]
    assert [r["lo"] for r in refused] == ["TST-LO-5"]
    assert "the doing runs long" in refused[0]["why"]


def test_rewriting_one_refused_row_prices_and_writes_only_that_objectives_lesson(engine, monkeypatch):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _priced(conn, 3)
    _waiting_for_a_lesson(conn, "TST-LO-5", "TST-LO-6")
    lead = _lead(conn)
    model(monkeypatch, refuse={"TST-LO-5", "TST-LO-6"})
    _start(client, lead, made["id"], "lessons")
    got = _estimate(client, lead, made["id"], "lessons", only="TST-LO-5")
    assert (got.json()["estimate"]["items"], got.json()["estimate"]["rupees"]) == (1, 6)
    model(monkeypatch)
    assert _start(client, lead, made["id"], "lessons", only=["TST-LO-5"]).status_code == 202
    step = _step(client, lead, made["id"], "lessons")
    assert [a["lo"] for a in step["answers"] if a["lo"] in ("TST-LO-5", "TST-LO-6")] == ["TST-LO-5"]
    assert [r["lo"] for r in step["refused"]] == ["TST-LO-6"]


def test_a_gate_or_a_step_the_studio_cannot_run_yet_is_refused_and_so_is_the_office(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    lead = _lead(conn)
    assert _estimate(client, lead, made["id"], "g1").status_code == 400
    assert _start(client, lead, made["id"], "objectives").status_code == 400
    assert _start(client, _lead(conn, "office"), made["id"], "units").status_code == 403
    assert _step(client, lead, made["id"], "units")["run"] is None


def test_starting_step_4_holds_the_grades_unlinked_statement_against_its_objectives_and_links_it_as_the_machines(
    engine, monkeypatch
):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    t = rows.tenant(conn)
    conn.execute(
        "insert into framework_statement (tenant_id, framework_code, code, kind, level_code, text)"
        " values (%s, %s, 'S4', 'learning_objective', 'Stage X', 'counts on in tens')",
        (t, studio_rows.FW),
    )
    conn.execute(
        "insert into config (tenant_id, key, value) values (%s, 'stmt.scope', %s) on conflict (tenant_id, key)"
        " do update set value = config.value || excluded.value",
        (
            t,
            json.dumps(
                {studio_rows.FW: {"kinds": ["learning_objective"], "levels": ["Stage X"], "subject": "NUM"}}
            ),
        ),
    )
    model(monkeypatch)
    lead = _lead(conn)
    assert _estimate(client, lead, made["id"], "link").json()["estimate"]["items"] == 1
    assert _start(client, lead, made["id"], "link").status_code == 202
    step = _step(client, lead, made["id"], "link")
    assert [(m["lo"], m["statement"], m["source"]) for m in step["mappings"] if m["statement"] == "S4"] == [
        ("TST-LO-3", "S4", "machine")
    ]
    assert (step["run"]["state"], step["run"]["done"]) == ("done", 1)


def _a_kind_of_question(conn, lo, kind="TST-KIND"):
    """A kind of question of the build's grade (skill set TST-KIND, template TST-KIND.T, three active questions) whose
    skill's registry skill sits over objective `lo` alone, made here in a unit heading of its own."""
    t = rows.tenant(conn)
    conn.execute(
        "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source)"
        " values (%s, %s, %s, 'Maths', %s, %s, 'adds two numbers', 's', 'machine')",
        (t, lo, studio_rows.GRADE, studio_rows.SUBJECT, f"questions {kind}"),
    )
    registry = rows.a_registry_skill(conn, t, "NUM.OPS.01" if kind == "TST-KIND" else "NUM.OPS.02")
    conn.execute(
        "insert into topic (tenant_id, code, subject_code, name, ord) values (%s, 'TST-TOPIC', %s, 'Adding', 99)"
        " on conflict do nothing",
        (t, studio_rows.SUBJECT),
    )
    conn.execute(
        "insert into skill (tenant_id, code, rung_code, name, learning_objective, difficulty, grade, descriptor,"
        " topic_code, registry_codes) values (%s, %s, %s, 'Kind', 'adds', '{}', %s, 'adds', 'TST-TOPIC', %s)",
        (t, kind, f"{kind}-RUNG", studio_rows.GRADE, [registry]),
    )
    conn.execute(
        "insert into learning_objective_skill (tenant_id, lo_code, skill_code) values (%s, %s, %s)",
        (t, lo, registry),
    )
    for k in range(3):
        conn.execute(
            "insert into item (tenant_id, item_key, template, rung_code, skill_codes, signal, fmt, spec, responses,"
            " skill_set_code, difficulty) values (%s, %s, %s, %s, %s, 'Procedural', 'bare_sum', %s, %s, %s, 'Easy')",
            (
                t,
                f"tst/{kind}/{k}",
                f"{kind}.T",
                f"{kind}-RUNG",
                [registry],
                json.dumps({"op": "+", "a": 2 + k, "b": 3}),
                json.dumps([{"rid": "a", "answer": 5 + k}]),
                kind,
            ),
        )


def test_starting_step_8_links_the_grades_kind_of_question_to_its_one_objective_checked(engine, monkeypatch):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _a_kind_of_question(conn, "TST-LO-Q")
    asked = model(monkeypatch)
    lead = _lead(conn)
    assert _estimate(client, lead, made["id"], "questions").json()["estimate"]["items"] == 1
    assert _start(client, lead, made["id"], "questions").status_code == 202
    step = _step(client, lead, made["id"], "questions")
    assert step["count"] == 2  # the build's one question link, and this one
    assert asked == [("TST-KIND/TST-KIND.T", "skill.question-objective.validate")]
    assert (step["run"]["state"], step["run"]["done"]) == ("done", 1)


def test_pausing_step_8_stops_it_before_its_next_kind_of_question(engine, monkeypatch):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _a_kind_of_question(conn, "TST-LO-Q", "TST-KIND")
    _a_kind_of_question(conn, "TST-LO-R", "TST-KIND2")
    lead = _lead(conn)
    paused = []
    asked = model(monkeypatch)
    checker = llm.generate

    def pause_then_check(conn_, purpose, variables, **k):
        if not paused:  # the lead presses Pause while the first kind is being checked
            run = _running(conn, made["id"], "questions")
            paused.append(
                client.post(f"/studio/runs/{run}/pause", headers=H, json={"actor": lead}).status_code
            )
        return checker(conn_, purpose, variables, **k)

    monkeypatch.setattr(llm, "generate", pause_then_check)
    _start(client, lead, made["id"], "questions")
    assert [a for a, _ in asked] == ["TST-KIND/TST-KIND.T"]
    step = _step(client, lead, made["id"], "questions")
    assert (step["count"], step["run"]["state"], step["run"]["done"]) == (2, "paused", 1)
