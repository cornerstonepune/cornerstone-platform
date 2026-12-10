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
