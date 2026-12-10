"""Steps 4 and 8 run from the Studio (ADR 0211, #1393): step 4 holds the grade's unlinked statements against its objectives
(stmt-match), step 8 links each kind of question to one objective (link-questions); both pause between items. The
fixture and calls are tests/studio_runs.py's."""

import json
import os

import pytest

from engine.adapters import llm
from tests import rows, studio_rows
from tests.studio_runs import (
    H,
    _a_kind_of_question,
    _estimate,
    _in_scope,
    _lead,
    _running,
    _start,
    _step,
    model,
)
from tests.studio_runs import (
    engine as engine,  # the fixture: the website's calls and the work on the test's transaction
)

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _an_unlinked_statement(conn, *codes):
    """Statements (S4 unless named) of the build's framework at the grade's level, linked to nothing, in the framework's
    stmt scope."""
    t = rows.tenant(conn)
    for code in codes or ("S4",):
        conn.execute(
            "insert into framework_statement (tenant_id, framework_code, code, kind, level_code, text)"
            " values (%s, %s, %s, 'learning_objective', 'Stage X', 'counts on in tens')",
            (t, studio_rows.FW, code),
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


def test_starting_step_4_holds_the_grades_unlinked_statement_against_its_objectives_and_links_it_as_the_machines(
    engine, monkeypatch
):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _an_unlinked_statement(conn)
    model(monkeypatch)
    lead = _lead(conn)
    assert _estimate(client, lead, made["id"], "link").json()["estimate"]["items"] == 1
    assert _start(client, lead, made["id"], "link").status_code == 202
    step = _step(client, lead, made["id"], "link")
    assert [(m["lo"], m["statement"], m["source"]) for m in step["mappings"] if m["statement"] == "S4"] == [
        ("TST-LO-3", "S4", "machine")
    ]
    assert (step["run"]["state"], step["run"]["done"]) == ("done", 1)


def test_a_fix_to_a_link_a_studio_run_made_names_the_prompt_version_that_made_it_not_the_one_live_now(
    engine, monkeypatch
):
    """S5: the run keeps the version it asked with; a later version going live does not rewrite what made the link."""
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _an_unlinked_statement(conn)
    t = rows.tenant(conn)
    for version, live in ((90, True), (91, False)):
        conn.execute(
            "insert into prompt (tenant_id, purpose, version, text, model, json_schema, active)"
            " values (%s, 'statement_match', %s, 'x', 'claude-sonnet-5-5', '{}', %s)",
            (t, version, live),
        )
    conn.execute(
        "update prompt set active = (version = 90) where tenant_id = %s and purpose = 'statement_match'", (t,)
    )
    model(monkeypatch)
    lead = _lead(conn)
    _start(client, lead, made["id"], "link")
    conn.execute(
        "update prompt set active = (version = 91) where tenant_id = %s and purpose = 'statement_match'", (t,)
    )
    key = f"TST-LO-3/{studio_rows.FW}/S4"
    got = client.post(
        "/studio/fixes",
        headers=H,
        json={"actor": lead, "build": made["id"], "step": "link", "kind": "mapping", "key": key,
              "change": {"action": "remove"}},
    )  # fmt: skip
    assert got.status_code == 200, got.text
    assert [f["prompt_version"] for f in _step(client, lead, made["id"], "link")["fixes"]] == [
        "statement_match v90"
    ]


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


def test_step_4_with_no_call_paid_for_yet_is_priced_from_its_prompt_never_at_nothing(engine):
    """S6: before any statement_match call has a cost, a call is priced by tokens (`spend.price`) like a lesson's."""
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _an_unlinked_statement(conn)
    got = _estimate(client, _lead(conn), made["id"], "link").json()["estimate"]
    assert got["items"] == 1 and got["rupees"] > 0 and got["worst_rupees"] >= got["rupees"]


def test_step_4_runs_only_the_statements_named_and_refuses_a_statement_not_the_builds(engine, monkeypatch):
    """H10: `only` is honoured: of two unlinked statements, only S5 is asked; S9 is not one of the build's."""
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _an_unlinked_statement(conn, "S4", "S5")
    asked = model(monkeypatch)
    lead = _lead(conn)
    assert _estimate(client, lead, made["id"], "link", only="S5").json()["estimate"]["items"] == 1
    assert _estimate(client, lead, made["id"], "link", only="S9").status_code == 400
    assert _start(client, lead, made["id"], "link", only=["S9"]).status_code == 400
    assert _start(client, lead, made["id"], "link", only=["S5"]).status_code == 202
    assert [a for a, _ in asked] == ["S5"]


def test_step_8_cannot_run_on_chosen_rows_and_says_so(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    got = _start(client, _lead(conn), made["id"], "questions", only=["TST-LO-1"])
    assert got.status_code == 400 and "every" in got.json()["detail"]
