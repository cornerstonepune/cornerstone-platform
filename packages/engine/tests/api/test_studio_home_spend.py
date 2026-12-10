"""The Studio's home (ADR 0211, S1): `GET /studio/builds` gives each build what its Studio runs have cost, the month's
spend against the campaign's cap, and each step's latest run, so a running step shows as running. The model is faked at
its adapter, which records each call's cost on its own `flow_run` row as the real one does."""

import json
import os

import pytest

from engine.adapters import llm
from tests import rows, studio_rows
from tests.studio_runs import H, _in_scope, _lead, _start, _waiting_for_a_lesson
from tests.studio_runs import (
    engine as engine,  # the fixture: the website's calls and the work on the test's transaction
)
from tests.test_curriculum_lessons import PASS, good

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _paid_model(monkeypatch, conn, inr):
    """Every call answers well and costs `inr` rupees, kept on a flow_run row of its purpose as the adapter keeps it."""

    def generate(conn_, purpose, variables, version=None, stage=None, about="", **_):
        conn.execute(
            "insert into flow_run (tenant_id, flow, trigger, status, cost_inr, finished_at)"
            " values (%s, %s, 'engine', 'ok', %s, now())",
            (rows.tenant(conn), purpose, inr),
        )
        return PASS if purpose.endswith(".validate") else good(lo=about)

    monkeypatch.setattr(llm, "generate", generate)


def _home(client, email):
    got = client.get("/studio/builds", headers=H, params={"actor": email})
    assert got.status_code == 200, got.text
    return got.json()


def _campaign(conn):
    """The lessons' calls spend from one campaign of $100 at ₹88 a dollar (₹8,800)."""
    camps = {
        "studio-test": {
            "cap_usd": 100,
            "margin_usd": 0,
            "inr_per_usd": 88,
            "stale_minutes": 10,
            "purposes": ["skill.lesson", "skill.lesson.validate"],
        }
    }
    conn.execute(
        "insert into config (tenant_id, key, value) values (%s, 'llm.campaigns', %s)"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (rows.tenant(conn), json.dumps(camps)),
    )


def test_each_build_shows_what_its_studio_runs_cost_and_the_month_against_the_campaign_cap(
    engine, monkeypatch
):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _campaign(conn)
    _waiting_for_a_lesson(conn, "TST-LO-5", "TST-LO-6")
    _paid_model(monkeypatch, conn, 3)  # two lessons, a writer and a checker call each: ₹12
    lead = _lead(conn)
    before = _home(client, lead)["spend"]["month_inr"]
    assert _start(client, lead, made["id"], "lessons").status_code == 202
    home = _home(client, lead)
    assert next(b for b in home["builds"] if b["id"] == made["id"])["spent_inr"] == 12
    assert home["spend"]["month_inr"] == before + 12
    assert home["spend"]["caps"] == [{"campaign": "studio-test", "cap_inr": 8800, "spent_inr": 12}]


def test_a_step_with_a_run_going_shows_its_run_on_the_home_page(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    conn.execute(
        "insert into flow_run (tenant_id, flow, trigger, request, idempotency_key)"
        " values (%s, 'curriculum.studio', 't', %s, %s)",
        (rows.tenant(conn), json.dumps({"build": made["id"], "step": "lessons"}), f"{made['id']}:lessons"),
    )
    build = next(b for b in _home(client, _lead(conn))["builds"] if b["id"] == made["id"])
    steps = {s["key"]: s for s in build["steps"]}
    assert steps["lessons"]["run"]["state"] == "running" and steps["units"]["run"] is None


def test_the_home_says_which_roles_the_person_holds_and_who_signs_each_builds_gates(engine):
    """So "Waiting on you" is a wait on a role the signed-in person holds: the person's roles today, and each build's
    named signer (config `curriculum.signer.<subject>`), none where the school has named none."""
    client, conn = engine
    made = studio_rows.a_build(conn)
    lead = _lead(conn)
    educator = _lead(conn, "class_teacher")
    conn.execute(
        "insert into config (tenant_id, key, value) values (%s, 'curriculum.signer.NUM', %s)"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (rows.tenant(conn), json.dumps(str(made["staff"]))),
    )
    home = _home(client, lead)
    assert "curriculum_lead" in home["me"]["roles"]
    assert next(b for b in home["builds"] if b["id"] == made["id"])["signer"] == str(made["staff"])
    assert "curriculum_lead" not in _home(client, educator)["me"]["roles"]
