"""The prompt page's guards (#1395, review round 4): two saves or two go-lives at once give one winner and a plain 409,
never a 500; a try or a score left running by a dead worker stops holding its sheet after the Studio's stale threshold,
and a run on one draft never blocks another; a score counts only against the core it was made with and the cases that
score a skill (`held`, as `engine skill eval` scores); the edit share follows the version a row names; step 4 is scored
by `engine eval statement_match`'s own measure and bars, its try held to a ceiling priced by code.

The model is faked at its adapter; everything runs on the test's transaction (tests/studio_runs.py's `engine`)."""

import json
import os

import pytest
from psycopg.errors import UniqueViolation

from engine.core import prompt_sheet, settings
from engine.curriculum import studio_prompt, studio_prompt_runs
from engine.curriculum import studio_sheet as sheet
from tests import rows, studio_rows
from tests.api.test_studio_prompt_routes import DRAFT, _draft, _keen, _model, _page, _post, _school
from tests.studio_runs import H
from tests.studio_runs import engine as engine  # noqa: F401  the fixture

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _me(conn, email):
    return conn.execute("select public.staff_of_email(%s) as id", (email,)).fetchone()["id"]


def _scored_at_bar(client, conn, monkeypatch, build, lead, text=DRAFT):
    version = _draft(client, lead, build, text)
    _model(monkeypatch, _keen)
    assert _post(client, lead, build, "scores", version=version).status_code == 202
    return version


# 1. two at once ------------------------------------------------------------------------------------------------------


def test_a_draft_saved_in_the_same_moment_as_another_is_refused_409_never_500(engine, monkeypatch):
    client, conn = engine
    made, lead = _school(conn)
    assert _draft(client, lead, made["id"]) == 2
    seen = sheet.versions(conn, rows.tenant(conn), "skill.lesson", "NUM")[
        1:
    ]  # as read before the other one's save
    monkeypatch.setattr(sheet, "versions", lambda *_: [dict(v) for v in seen])
    got = _post(client, lead, made["id"], "drafts", text=DRAFT + "\nAnd one more line.")
    assert got.status_code == 409, got.text
    assert "same moment" in got.json()["detail"]


def test_a_draft_locks_the_sheets_rows_before_it_counts_them(engine, monkeypatch):
    client, conn = engine
    made, lead = _school(conn)
    said: list[str] = []
    real = conn.execute

    def execute(sql, *a, **k):
        said.append(str(sql))
        return real(sql, *a, **k)

    monkeypatch.setattr(conn, "execute", execute)
    studio_prompt.draft(conn, rows.tenant(conn), made["id"], "lessons", DRAFT, _me(conn, lead), None)
    locked = next(i for i, s in enumerate(said) if "prompt_sheet" in s and "for update" in s)
    counted = next(i for i, s in enumerate(said) if s.startswith("select version, text, active"))
    assert locked < counted


def test_of_two_versions_made_live_from_the_same_page_one_wins_and_the_other_is_refused_409(
    engine, monkeypatch
):
    client, conn = engine
    made, lead = _school(conn)
    v2 = _scored_at_bar(client, conn, monkeypatch, made["id"], lead)
    v3 = _scored_at_bar(client, conn, monkeypatch, made["id"], lead, DRAFT + "\nA third.")
    first = _post(client, lead, made["id"], "live", version=v2, was=1)
    second = _post(client, lead, made["id"], "live", version=v3, was=1)
    assert first.status_code == 200, first.text
    assert second.status_code == 409 and "went live" in second.json()["detail"]
    assert [(v["version"], v["active"]) for v in _page(client, lead, made["id"])["versions"]] == [
        (3, False),
        (2, True),
        (1, False),
    ]
    again = _post(client, lead, made["id"], "live", version=v2, was=1)
    assert again.status_code == 409


def test_a_unique_clash_while_going_live_is_a_409(engine, monkeypatch):
    client, conn = engine
    made, lead = _school(conn)
    v2 = _scored_at_bar(client, conn, monkeypatch, made["id"], lead)

    def clash(*_):
        raise UniqueViolation("prompt_sheet_one_active_idx")

    monkeypatch.setattr(studio_prompt, "_flip", clash)
    got = _post(client, lead, made["id"], "live", version=v2)
    assert got.status_code == 409 and "same moment" in got.json()["detail"]


# 2. a dead worker -----------------------------------------------------------------------------------------------------


def _left_running(conn, build, lead, version, flow_start, minutes):
    run = flow_start(conn, rows.tenant(conn), build, "lessons", version, _me(conn, lead))
    conn.execute("set local session_replication_role = replica")  # past the trigger that keeps updated_at now
    conn.execute(
        "update flow_run set updated_at = now() - make_interval(mins => %s) where id = %s", (minutes, run)
    )
    conn.execute("set local session_replication_role = origin")
    return run


def test_a_try_left_running_past_the_stale_threshold_frees_its_draft_and_the_page_stops_waiting(
    engine, monkeypatch
):
    client, conn = engine
    made, lead = _school(conn)
    version = _draft(client, lead, made["id"])
    stale = int(settings.required(conn, "curriculum.studio.stale_minutes"))
    dead = _left_running(conn, made["id"], lead, version, studio_prompt_runs.start_try, stale + 1)
    assert _page(client, lead, made["id"])["tried"]["state"] == "stalled"
    _model(monkeypatch, _keen)
    got = _post(client, lead, made["id"], "tries", version=version)
    assert got.status_code == 202, got.text
    old = conn.execute(
        "select status, error, idempotency_key from flow_run where id = %s", (dead,)
    ).fetchone()
    assert old["status"] == "error" and "no sign of life" in old["error"] and old["idempotency_key"] is None


def test_a_score_still_alive_holds_its_draft(engine):
    client, conn = engine
    made, lead = _school(conn)
    version = _draft(client, lead, made["id"])
    _left_running(conn, made["id"], lead, version, studio_prompt_runs.start_score, 1)
    got = _post(client, lead, made["id"], "scores", version=version)
    assert got.status_code == 409


def test_a_run_on_one_draft_never_blocks_a_run_on_another(engine, monkeypatch):
    client, conn = engine
    made, lead = _school(conn)
    v2 = _draft(client, lead, made["id"])
    v3 = _draft(client, lead, made["id"], DRAFT + "\nA third.")
    _left_running(conn, made["id"], lead, v2, studio_prompt_runs.start_try, 0)
    _model(monkeypatch, _keen)
    assert _post(client, lead, made["id"], "tries", version=v3).status_code == 202


# 3. the score is the core's and the held cases' -----------------------------------------------------------------------


def test_a_score_reads_the_held_cases_as_engine_skill_eval_does(engine):
    client, conn = engine
    made, lead = _school(conn)
    assert _page(client, lead, made["id"])["cases"] == {"good": 6, "planted": 21, "smoke": 6}


def test_a_score_made_against_another_core_cannot_go_live(engine, monkeypatch):
    client, conn = engine
    made, lead = _school(conn)
    version = _scored_at_bar(client, conn, monkeypatch, made["id"], lead)
    real = prompt_sheet.core
    monkeypatch.setattr(prompt_sheet, "core", lambda p: real(p) + "\nA new line in the core.")
    got = _post(client, lead, made["id"], "live", version=version)
    assert got.status_code == 409 and "core" in got.json()["detail"]


# 4. the edit share by the version a row names -------------------------------------------------------------------------


def test_the_edit_share_follows_the_version_a_row_names_and_says_when_it_went_by_time(engine):
    client, conn = engine
    made, lead = _school(conn)
    _draft(client, lead, made["id"])
    conn.execute("update lesson set made_by = 'skill.lesson NUM sheet v2' where code = 'TST-L2'")
    conn.execute("update lesson set made_by = 'skill.lesson v0' where code = 'TST-L3'")  # before the sheets
    v2, v1 = _page(client, lead, made["id"])["versions"]
    assert v2["edited"] == {"made": 1, "edited": 0, "share": 0.0, "by_time": 0}
    assert v1["edited"] == {"made": 1, "edited": 0, "share": 0.0, "by_time": 1}


# 5. step 4 -----------------------------------------------------------------------------------------------------------


def _statements(conn):
    """The build's framework in scope for the statement matcher; its two linked statements share words with the
    objectives, and a third at the grade's level waits for a link."""
    t = rows.tenant(conn)
    scope = {studio_rows.FW: {"kinds": ["learning_objective"], "levels": ["Stage X"], "subject": "NUM"}}
    conn.execute(
        "insert into config (tenant_id, key, value) values (%s, 'stmt.scope', %s)"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (t, json.dumps(scope)),
    )
    conn.execute("update framework_statement set text = 'the child can count to ten' where framework_code = %s",
                 (studio_rows.FW,))  # fmt: skip
    conn.execute(
        "update learning_objective set title = 'the child can count to ten' where code like 'TST-LO-%%'"
    )
    conn.execute(
        "insert into framework_statement (tenant_id, framework_code, code, kind, level_code, text)"
        " values (%s, %s, 'S4', 'learning_objective', 'Stage X', 'the child can share')",
        (t, studio_rows.FW),
    )


def _matcher(purpose, about):
    return {"matches": [{"objective_code": {"S1": "TST-LO-1", "S2": "TST-LO-2"}.get(about, "TST-LO-3"),
                         "relation": "meets", "confidence": 0.9, "reason": "r"}]}  # fmt: skip


def test_step_4_is_scored_on_the_statement_matchers_own_reference_and_bars_and_can_go_live(
    engine, monkeypatch
):
    client, conn = engine
    made, lead = _school(conn)
    _statements(conn)
    p = _page(client, lead, made["id"], "link")
    assert p["bars"] == settings.numbers(conn, "eval.statement_match.")
    assert p["cases"] == {"reference": 2}
    assert p["score_price"] > 0 and p["tries"] == {"count": 3, "of": "statements"}
    got = _post(client, lead, made["id"], "drafts", "link", text="Statements are a framework's words.")
    version = got.json()["version"]
    asked = _model(monkeypatch, _matcher)
    assert _post(client, lead, made["id"], "scores", "link", version=version).status_code == 202
    assert {(a["subject"], a["sheet"]) for a in asked} == {("NUM", version)}
    scored = _page(client, lead, made["id"], "link")["versions"][0]["score"]
    assert scored["state"] == "done" and scored["short"] == [], scored
    assert scored["scores"]["agree"] == 1.0
    assert _post(client, lead, made["id"], "live", "link", version=version).status_code == 200


def test_step_4s_try_with_no_spend_history_is_priced_by_code_never_nothing_and_held_to_it(
    engine, monkeypatch
):
    client, conn = engine
    made, lead = _school(conn)
    _statements(conn)
    conn.execute("delete from config where key = 'skill.measured_inr_per_call'")
    conn.execute("delete from flow_run where flow = any(%s)", (["statement_match", "lo_skill_match"],))
    version = _post(
        client, lead, made["id"], "drafts", "link", text="Statements are a framework's words."
    ).json()["version"]
    p = _page(client, lead, made["id"], "link")
    assert p["try_price"] > 0
    ceilings = []
    real = studio_prompt_runs._link_capped

    def spy(ask, conn, limit, each, since):
        ceilings.append((limit, each))
        return real(ask, conn, limit, each, since)

    monkeypatch.setattr(studio_prompt_runs, "_link_capped", spy)
    _model(monkeypatch, _matcher)
    assert _post(client, lead, made["id"], "tries", "link", version=version).status_code == 202
    assert ceilings and ceilings[0][0] == pytest.approx(p["try_price"]) and ceilings[0][1] > 0
    tried = _page(client, lead, made["id"], "link")["tried"]
    assert tried["state"] == "done" and [o["about"] for o in tried["outputs"]] == ["S4"]


def test_a_link_call_past_its_ceiling_is_never_made():
    calls = []
    ask = studio_prompt_runs._link_capped(
        lambda v, a: calls.append(a) or {}, None, 5.0, 3.0, 0.0, spent=lambda: 0.0
    )
    ask({}, "S1")
    with pytest.raises(Exception, match="ceiling"):
        ask({}, "S2")
    assert calls == ["S1"]


# 6 and 7. what the page is told ---------------------------------------------------------------------------------------


def test_the_page_is_told_the_try_count_and_wording_from_the_engine_and_step_8_is_scored_only(engine):
    client, conn = engine
    made, lead = _school(conn)
    assert _page(client, lead, made["id"])["tries"] == {"count": 3, "of": "objectives"}
    q = _page(client, lead, made["id"], "questions")
    assert q["tries"] is None and q["try_price"] is None
    got = _post(client, lead, made["id"], "tries", "questions", version=1)
    assert got.status_code == 400
    detail = got.json()["detail"]
    names = [r["name"] for r in conn.execute("select name from curriculum_step where key = any(%s) order by ord",
                                             (["objectives", "link", "lessons"],))]  # fmt: skip
    assert all(n in detail for n in names)


def test_the_run_view_says_which_steps_have_a_sheet(engine):
    client, conn = engine
    made, lead = _school(conn)
    got = client.get(f"/studio/builds/{made['id']}", headers=H, params={"actor": lead})
    have = {s["key"]: s.get("sheet") for s in got.json()["build"]["steps"]}
    assert have["lessons"] is True and have["units"] is False


def test_the_try_count_and_the_longest_sheet_are_threshold_rows(engine):
    client, conn = engine
    made, lead = _school(conn)
    t = rows.tenant(conn)
    conn.execute(
        "update config set value = '40' where tenant_id = %s and key = 'curriculum.studio.sheet_max_chars'",
        (t,),
    )
    got = _post(client, lead, made["id"], "drafts", text="x" * 41)
    assert got.status_code == 400 and "40" in got.json()["detail"]
    conn.execute(
        "update config set value = '2' where tenant_id = %s and key = 'curriculum.studio.sheet_tries'", (t,)
    )
    assert _page(client, lead, made["id"])["tries"]["count"] == 2
