"""A step's prompt page in the Curriculum Studio (#1395, drawing s4): `GET /studio/builds/{id}/prompts/{step}` shows the
locked core and the build's subject's sheet versions; `POST .../drafts` keeps a new version, not live, and logs it as a
fix; `POST .../tries` runs a draft on a few of the build's objectives and keeps nothing; `POST .../scores` scores it on its
skill's test cases in the background; `POST .../live` makes it live only at or above every bar.

The model is faked at its adapter (`llm.generate`); the website's calls and the background work share the test's
transaction, rolled back. The rows are tests/studio_rows.py's (Grade 9 maths, NUM)."""

import json
import os

import pytest

from engine.adapters import llm
from engine.core import settings
from tests import rows, studio_rows
from tests.studio_runs import H, _in_scope, _lead, _priced
from tests.studio_runs import (
    engine as engine,  # the fixture: the website's calls and the work on the test's transaction
)
from tests.test_curriculum_lessons import PASS, fail, good

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

SKILLS = settings.SEED / "skills" / "lesson"
GOLD = {c["id"]: c for c in json.loads((SKILLS / "gold.json").read_text())["cases"]}
PLANTED = {c["id"] for c in json.loads((SKILLS / "planted_bad_gold.json").read_text())["cases"]}
SMOKE = {c["id"]: c["input"] for c in json.loads((SKILLS / "smoke.json").read_text())["cases"]}
DRAFT = (
    "School words: exchange or regroup.\nSettings children know: a kirana shop, auto fares, cricket scores."
)


def _url(build, step="lessons", what=""):
    return f"/studio/builds/{build}/prompts/{step}" + (f"/{what}" if what else "")


def _page(client, email, build, step="lessons"):
    got = client.get(_url(build, step), headers=H, params={"actor": email})
    assert got.status_code == 200, got.text
    return got.json()["prompt"]


def _post(client, email, build, what, step="lessons", **body):
    return client.post(_url(build, step, what), headers=H, json={"actor": email, **body})


def _draft(client, email, build, text=DRAFT):
    got = _post(client, email, build, "drafts", text=text)
    assert got.status_code == 201, got.text
    return got.json()["version"]


def _model(monkeypatch, seeing):
    """The model, faked at its adapter: `seeing(purpose, about)` answers; every call's subject and sheet are kept."""
    asked: list[dict] = []

    def generate(conn, purpose, variables, version=None, stage=None, about="", subject=None, sheet=None, **_):
        asked.append(
            {"purpose": purpose, "about": about, "subject": subject, "sheet": sheet, "version": version}
        )
        return seeing(purpose, about)

    monkeypatch.setattr(llm, "generate", generate)
    return asked


def _keen(purpose, about):
    """A model that writes the gold answer where a case has one and a checker that fails exactly the planted faults."""
    if purpose.endswith(".validate"):
        return fail("a planted fault") if about in PLANTED else PASS
    if about in SMOKE:
        given = SMOKE[about]
        return good(
            lo=given["objective"]["code"], mistake=(given["misconceptions"] or [{"code": "new"}])[0]["code"]
        )
    return GOLD[about]["good"] if about in GOLD and "good" in GOLD[about] else good(lo=about)


def _blind(purpose, about):
    """A checker that passes everything: it catches no planted fault."""
    return PASS if purpose.endswith(".validate") else good(lo=about)


def _school(conn):
    _in_scope(conn)
    _priced(conn, 1)
    made = studio_rows.a_build(conn)
    # these tests start from the live sheet alone: a later seeded draft (NUM skill.lesson v2, #1477) would shift every
    # version number they read. Inside the test's transaction, past the trigger that keeps every version.
    conn.execute("set local session_replication_role = replica")
    conn.execute(
        "delete from prompt_sheet where purpose = 'skill.lesson' and subject = 'NUM' and not active and made_by is null"
    )
    conn.execute("set local session_replication_role = origin")
    return made, _lead(conn)


def test_the_page_shows_the_locked_core_and_the_maths_sheet_live_with_the_bars_and_the_test_cases(engine):
    client, conn = engine
    made, lead = _school(conn)
    p = _page(client, lead, made["id"])
    assert p["subject"] == "NUM" and p["step"]["purpose"] == "skill.lesson"
    assert p["slot"] in p["core"]
    (v1,) = p["versions"]
    assert (v1["version"], v1["active"]) == (1, True)
    assert v1["text"] and v1["text"] not in p["core"]
    assert p["bars"]["catch"] == 0.9 and p["bars"]["clean"] == 0.9
    assert p["cases"] == {
        "good": 6,
        "planted": 21,
        "smoke": 6,
    }  # the held cases, as `engine skill eval` scores
    assert p["score_price"] > 0 and p["try_price"] == 3 * 2 * (
        1 + 1
    )  # 3 lessons, writer + checker, retried once


def test_the_checker_step_shows_its_writers_sheet_and_a_step_with_no_sheet_is_refused(engine):
    client, conn = engine
    made, lead = _school(conn)
    assert _page(client, lead, made["id"], "checker")["step"]["sheet_purpose"] == "skill.lesson"
    got = client.get(_url(made["id"], "units"), headers=H, params={"actor": lead})
    assert got.status_code == 400


def test_a_draft_is_a_new_version_not_live_and_is_logged_as_a_prompt_fix(engine):
    client, conn = engine
    made, lead = _school(conn)
    was = _page(client, lead, made["id"])["versions"][0]["text"]
    assert _draft(client, lead, made["id"]) == 2
    v2, v1 = _page(client, lead, made["id"])["versions"]
    assert (v2["version"], v2["active"], v2["text"]) == (2, False, DRAFT)
    assert v2["made_by"] is not None and v1["active"]
    fix = conn.execute(
        "select kind, target_table, before, after, prompt_version from curriculum_fix where build_id = %s"
        " and step_key = 'lessons'",
        (made["id"],),
    ).fetchone()
    assert (fix["kind"], fix["target_table"]) == ("prompt", "prompt_sheet")
    assert fix["before"] == {"version": 1, "text": was} and fix["after"] == {"version": 2, "text": DRAFT}
    assert fix["prompt_version"] == "skill.lesson NUM sheet v1"


def test_a_draft_that_holds_the_slot_or_changes_nothing_is_refused(engine):
    client, conn = engine
    made, lead = _school(conn)
    live = _page(client, lead, made["id"])["versions"][0]["text"]
    assert _post(client, lead, made["id"], "drafts", text="Rules: {{sheet}}").status_code == 400
    assert _post(client, lead, made["id"], "drafts", text=live).status_code == 400
    assert _post(client, lead, made["id"], "drafts", text="   ").status_code == 400
    assert len(_page(client, lead, made["id"])["versions"]) == 1


def test_trying_a_draft_writes_three_lessons_with_the_draft_and_keeps_none(engine, monkeypatch):
    client, conn = engine
    made, lead = _school(conn)
    for code, unit_ord in (("TST-LO-1", 1), ("TST-LO-2", 2), ("TST-LO-3", 3)):
        studio_rows.placed(conn, code, "TST-U1", unit_ord)
    version = _draft(client, lead, made["id"])
    asked = _model(monkeypatch, _blind)
    lessons_before = conn.execute("select count(*) as n from lesson").fetchone()["n"]
    got = _post(client, lead, made["id"], "tries", version=version)
    assert got.status_code == 202, got.text
    tried = _page(client, lead, made["id"])["tried"]
    assert (tried["state"], tried["version"]) == ("done", 2)
    assert [o["about"] for o in tried["outputs"]] == ["TST-LO-1", "TST-LO-2", "TST-LO-3"]
    assert all(o["ok"] and o["words"] for o in tried["outputs"])
    assert {(a["subject"], a["sheet"]) for a in asked} == {("NUM", 2)}, "every call asks with the draft"
    assert conn.execute("select count(*) as n from lesson").fetchone()["n"] == lessons_before


def test_a_draft_scored_below_its_bar_cannot_go_live(engine, monkeypatch):
    client, conn = engine
    made, lead = _school(conn)
    version = _draft(client, lead, made["id"])
    asked = _model(monkeypatch, _blind)
    assert _post(client, lead, made["id"], "scores", version=version).status_code == 202
    assert {(a["subject"], a["sheet"]) for a in asked} == {("NUM", 2)}
    v2 = _page(client, lead, made["id"])["versions"][0]
    assert v2["score"]["state"] == "done"
    assert v2["score"]["scores"]["catch"] == 0
    assert any(s.startswith("catch") for s in v2["score"]["short"])
    got = _post(client, lead, made["id"], "live", version=version)
    assert got.status_code == 409 and "below its bar" in got.json()["detail"]
    assert [v["active"] for v in _page(client, lead, made["id"])["versions"]] == [False, True]


def test_a_draft_not_scored_cannot_go_live(engine):
    client, conn = engine
    made, lead = _school(conn)
    version = _draft(client, lead, made["id"])
    got = _post(client, lead, made["id"], "live", version=version)
    assert got.status_code == 409 and "not been scored" in got.json()["detail"]


def test_a_draft_scored_at_its_bars_goes_live_in_place_of_the_live_one_and_who_and_which_scores_are_kept(
    engine, monkeypatch
):
    client, conn = engine
    made, lead = _school(conn)
    version = _draft(client, lead, made["id"])
    _model(monkeypatch, _keen)
    assert _post(client, lead, made["id"], "scores", version=version).status_code == 202
    scored = _page(client, lead, made["id"])["versions"][0]["score"]
    assert scored["short"] == [], scored["scores"]
    got = _post(client, lead, made["id"], "live", version=version)
    assert got.status_code == 200, got.text
    assert got.json()["live"]["was"] == 1
    assert [(v["version"], v["active"]) for v in _page(client, lead, made["id"])["versions"]] == [
        (2, True),
        (1, False),
    ]
    rec = conn.execute(
        "select request from flow_run where flow = 'curriculum.studio.live' order by started_at desc limit 1"
    ).fetchone()["request"]
    me = conn.execute("select public.staff_of_email(%s)::text as id", (lead,)).fetchone()["id"]
    assert (rec["by"], rec["version"], rec["was"], rec["scores"]) == (me, 2, 1, scored["scores"])
    assert rec["bars"]["catch"] == 0.9


def test_the_version_table_says_how_much_of_the_work_made_under_each_version_educators_edited(
    engine, monkeypatch
):
    client, conn = engine
    made, lead = _school(conn)
    # the build's three lessons were made under the seeded sheet; an educator rewrote a line of one
    conn.execute(
        "insert into curriculum_fix (tenant_id, build_id, step_key, target_table, target_key, kind, before, after,"
        " \"by\") values (%s, %s, 'lessons', 'lesson', 'TST-L1', 'answer', '{\"text\": \"a\"}', '{\"text\": \"b\"}',"
        " %s)",
        (rows.tenant(conn), made["id"], made["staff"]),
    )
    version = _draft(client, lead, made["id"])
    v2, v1 = _page(client, lead, made["id"])["versions"]
    assert v1["edited"] == {"made": 3, "edited": 1, "share": pytest.approx(1 / 3), "by_time": 3}
    assert v2["edited"] is None, "a draft never live made nothing"
    _model(monkeypatch, _keen)
    _post(client, lead, made["id"], "scores", version=version)
    assert _post(client, lead, made["id"], "live", version=version).status_code == 200
    v2, v1 = _page(client, lead, made["id"])["versions"]
    assert v2["edited"] == {"made": 0, "edited": 0, "share": None, "by_time": 0}
    assert v1["edited"]["made"] == 3
