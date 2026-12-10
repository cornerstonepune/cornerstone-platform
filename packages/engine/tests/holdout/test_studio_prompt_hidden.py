"""Access, money and the bar on a subject sheet (#1395, ADR 0211, ADR 0124): the prompt page's every route is refused
without the `curriculum` right and changes nothing; a try or a score whose code-priced worst case would take its
campaign past the cap is refused before any call and leaves no run; and the engine itself refuses to make a sheet live
below its skill's bars, whatever the score row says about itself."""

import json
import os

import pytest
from psycopg.types.json import Jsonb

from engine.core import settings
from engine.curriculum import studio, studio_prompt, studio_sheet
from tests import rows, studio_rows
from tests import studio_runs as runs
from tests.api.test_studio_prompt_routes import DRAFT, _blind, _model, _post, _url
from tests.studio_runs import H, _in_scope, _lead, _priced

engine = runs.engine

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _sheets(conn):
    return conn.execute("select version, active from prompt_sheet where purpose = 'skill.lesson' and subject = 'NUM'"
                        " order by version").fetchall()  # fmt: skip


def test_without_the_curriculum_right_every_prompt_route_is_refused_and_nothing_changes(engine, monkeypatch):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _, outsider = rows.a_member_of_staff(conn)  # on the staff list, holding no role
    before = _sheets(conn)
    asked = _model(monkeypatch, _blind)
    assert client.get(_url(made["id"]), headers=H, params={"actor": outsider}).status_code == 403
    assert _post(client, outsider, made["id"], "drafts", text=DRAFT).status_code == 403
    for what in ("tries", "scores", "live"):
        assert _post(client, outsider, made["id"], what, version=1).status_code == 403
    assert _sheets(conn) == before and asked == []


def _campaign(conn, cap_usd):
    camps = settings.config(conn, "llm.campaigns", tenant=rows.tenant(conn)) or {}
    purposes = ["skill.lesson", "skill.lesson.validate"]
    for c in camps.values():
        c["purposes"] = [p for p in c["purposes"] if p not in purposes]
    camps["studio-test"] = {"cap_usd": cap_usd, "margin_usd": 0, "inr_per_usd": 88, "stale_minutes": 10,
                            "purposes": purposes}  # fmt: skip
    conn.execute(
        "insert into config (tenant_id, key, value) values (%s, 'llm.campaigns', %s)"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (rows.tenant(conn), json.dumps(camps)),
    )


def test_a_try_or_a_score_past_the_campaigns_cap_is_refused_before_any_call_and_leaves_no_run(
    engine, monkeypatch
):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _in_scope(conn)
    _priced(
        conn, 3
    )  # a try: 3 lessons x 2 tries x (writer + checker) x ₹3 = ₹36, past a cap of $0.20 = ₹17.60
    _campaign(conn, 0.2)
    lead = _lead(conn)
    got = _post(client, lead, made["id"], "drafts", text=DRAFT)
    assert got.status_code == 201, got.text
    asked = _model(monkeypatch, _blind)
    for what in ("tries", "scores"):
        got = _post(client, lead, made["id"], what, version=got.json()["version"] if what == "tries" else 2)
        assert got.status_code == 402, got.text
        assert "cap" in got.json()["detail"]
    assert asked == []
    assert (
        conn.execute(
            "select count(*) as n from flow_run where flow like 'curriculum.studio.%%' and flow <> 'curriculum.studio'"
        ).fetchone()["n"]
        == 0
    )


def test_the_engine_refuses_a_sheet_below_its_bars_even_when_its_score_row_claims_none_short(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    lead = _lead(conn)
    version = _post(client, lead, made["id"], "drafts", text=DRAFT).json()["version"]
    me = conn.execute("select public.staff_of_email(%s) as id", (lead,)).fetchone()["id"]
    bars = settings.numbers(conn, "skill_bar.lesson.")
    low = {**{m: 1.0 for m in bars}, "catch": bars["catch"] - 0.01}
    conn.execute(
        "insert into flow_run (tenant_id, flow, trigger, request, status, result) values (%s, %s, 'test', %s, 'ok', %s)",
        (rows.tenant(conn), studio_sheet.SCORE,
         Jsonb({"purpose": "skill.lesson", "subject": "NUM", "version": version, "build": made["id"]}),
         Jsonb({"scores": low, "short": []})),
    )  # fmt: skip
    with pytest.raises(studio.Refused) as no:
        studio_prompt.make_live(conn, rows.tenant(conn), made["id"], "lessons", version, me)
    assert no.value.status == 409 and "catch" in str(no.value)
    live = {r["version"]: r["active"] for r in _sheets(conn)}
    assert live[version] is False and sum(live.values()) == 1
