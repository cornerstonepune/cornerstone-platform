"""Running a step of a curriculum in the Studio (ADR 0211, #1393): `GET /studio/builds/{id}/steps/{key}/estimate` prices a
step by code before anything is spent (a code step costs nothing); `POST /studio/runs` starts one step of one build, or only
some of its rows, as a `flow_run` worked in the background by the same engine functions the `curriculum run` workflow calls;
`POST /studio/runs/{id}/pause` stops it between items; `GET /studio/builds/{id}` shows each step's latest run. The model is
faked at its adapter (`llm.generate`); the website's calls and the background work share the test's transaction, rolled
back. The rows are tests/studio_rows.py's."""

import json
import os

import pytest

from engine.adapters import llm
from tests import rows, studio_rows
from tests.studio_runs import (
    H,
    _estimate,
    _in_scope,
    _lead,
    _priced,
    _running,
    _start,
    _step,
    _waiting_for_a_lesson,
    model,
)
from tests.studio_runs import (
    engine as engine,  # the fixture: the website's calls and the work on the test's transaction
)

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def test_ordering_into_units_is_code_and_its_estimate_is_nothing(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    got = _estimate(client, _lead(conn), made["id"], "units")
    assert got.status_code == 200, got.text
    assert got.json()["estimate"]["rupees"] == 0
    assert got.json()["estimate"]["items"] == 3  # the three live objectives with no unit yet


def test_lessons_are_priced_by_code_a_maker_and_a_checker_call_each_with_every_round_as_the_worst(engine):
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
        "worst_rupees": 48,  # each: 3 checker rounds (maker + checker, ₹6) and 2 code-only tries (₹3)
    }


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
    # ADR 0202: the seeded lesson prompt has not passed its score (SKILL.md active: false), so with
    # curriculum.lessons.unscored_drafts on, a lesson the checker passes is kept as an unsigned draft
    assert {a["lo"]: a["status"] for a in step["answers"] if a["lo"] in ("TST-LO-5", "TST-LO-6")} == {
        "TST-LO-5": "draft",
        "TST-LO-6": "draft",
    }
    assert (step["run"]["state"], step["run"]["done"]) == ("done", 2)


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
    # the page says it in plain words; the model's own error stays on the run's flow_run row
    assert run["state"] == "error" and "error" not in run
    assert run["why"] == "The model could not be reached, so the run stopped. What it finished is kept."
    raw = conn.execute("select error from flow_run where id = %s", (run["id"],)).fetchone()["error"]
    assert "the model is unavailable" in raw
    assert _start(client, lead, made["id"], "lessons").status_code == 202


def _stale(conn, made, minutes):
    """A step 6 run left running `minutes` ago with no sign of life since (its server stopped mid-run)."""
    conn.execute(
        "insert into config (tenant_id, key, value) values (%s, 'curriculum.studio.stale_minutes', '10')"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (rows.tenant(conn),),
    )
    return conn.execute(
        "insert into flow_run (tenant_id, flow, trigger, request, idempotency_key, started_at, updated_at)"
        " values (%s, 'curriculum.studio', 't', %s, %s, now() - make_interval(mins => %s),"
        " now() - make_interval(mins => %s)) returning id::text as id",
        (
            rows.tenant(conn),
            json.dumps({"build": made["id"], "step": "lessons", "only": []}),
            f"{made['id']}:lessons",
            minutes,
            minutes,
        ),
    ).fetchone()["id"]


def test_a_run_left_running_with_no_sign_of_life_shows_stalled_and_a_new_start_resumes_the_rest(
    engine, monkeypatch
):
    """S9: past `curriculum.studio.stale_minutes` a running run with no heartbeat no longer holds the step."""
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _waiting_for_a_lesson(conn, "TST-LO-5")
    old = _stale(conn, made, 30)
    lead = _lead(conn)
    assert _step(client, lead, made["id"], "lessons")["run"]["state"] == "stalled"
    model(monkeypatch)
    got = _start(client, lead, made["id"], "lessons")
    assert got.status_code == 202, got.text
    assert _step(client, lead, made["id"], "lessons")["run"]["state"] == "done"
    ended = conn.execute("select status, error from flow_run where id = %s", (old,)).fetchone()
    assert ended["status"] == "error" and "no sign of life" in ended["error"]


def test_a_run_with_a_recent_heartbeat_still_holds_the_step(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _waiting_for_a_lesson(conn, "TST-LO-5")
    _stale(conn, made, 2)
    lead = _lead(conn)
    assert _step(client, lead, made["id"], "lessons")["run"]["state"] == "running"
    assert _start(client, lead, made["id"], "lessons").status_code == 409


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


def test_step_5_cannot_run_on_chosen_rows_and_step_6_refuses_a_row_not_the_builds(engine):
    """H10: step 5 plans the whole grade, so `only` is refused; step 6 takes only the build's own objectives."""
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _waiting_for_a_lesson(conn, "TST-LO-5")
    lead = _lead(conn)
    assert _estimate(client, lead, made["id"], "units", only="TST-LO-1").status_code == 400
    assert _start(client, lead, made["id"], "units", only=["TST-LO-1"]).status_code == 400
    assert _estimate(client, lead, made["id"], "lessons", only="NOT-OURS").status_code == 400
    assert _start(client, lead, made["id"], "lessons", only=["NOT-OURS"]).status_code == 400
    assert _step(client, lead, made["id"], "lessons")["run"] is None
