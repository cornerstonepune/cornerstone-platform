"""Money (ADR 0124, ADR 0211, #1393): a step started from the Studio whose estimate would take its campaign past the cap
(config `llm.campaigns`, `adapters/llm_budget.py`) is refused before any call is made, and leaves no run."""

import json
import os

import pytest

from engine.core import settings
from tests import rows, studio_rows
from tests.api import test_studio_step_runs as runs
from tests.api.test_studio_step_runs import (
    _in_scope,
    _lead,
    _priced,
    _start,
    _step,
    _waiting_for_a_lesson,
    model,
)

engine = (
    runs.engine
)  # the run routes' fixture: the website's calls and the background work on the test's transaction

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _campaign(conn, cap_usd):
    """The lessons' writer and checker spend from one campaign of `cap_usd` dollars, no margin, ₹88 a dollar."""
    camps = settings.config(conn, "llm.campaigns", tenant=rows.tenant(conn)) or {}
    camps["studio-test"] = {
        "cap_usd": cap_usd,
        "margin_usd": 0,
        "inr_per_usd": 88,
        "stale_minutes": 10,
        "purposes": ["skill.lesson", "skill.lesson.validate"],
    }
    conn.execute(
        "insert into config (tenant_id, key, value) values (%s, 'llm.campaigns', %s)"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (rows.tenant(conn), json.dumps(camps)),
    )


def test_a_start_whose_worst_case_would_pass_the_campaign_cap_is_refused_before_any_call(engine, monkeypatch):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _priced(conn, 3)  # two lessons: worst case 2 x (2 + 2 calls) x ₹3 = ₹24, past a cap of $0.20 = ₹17.60
    _waiting_for_a_lesson(conn, "TST-LO-5", "TST-LO-6")
    _campaign(conn, 0.2)
    asked = model(monkeypatch)
    lead = _lead(conn)
    got = _start(client, lead, made["id"], "lessons")
    assert got.status_code == 402, got.text
    assert "cap" in got.json()["detail"]
    assert asked == []
    assert _step(client, lead, made["id"], "lessons")["run"] is None


def test_the_same_start_under_a_cap_with_room_runs(engine, monkeypatch):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _priced(conn, 3)
    _waiting_for_a_lesson(conn, "TST-LO-5", "TST-LO-6")
    _campaign(conn, 100_000)
    model(monkeypatch)
    lead = _lead(conn)
    assert _start(client, lead, made["id"], "lessons").status_code == 202
    assert _step(client, lead, made["id"], "lessons")["run"]["state"] == "done"
