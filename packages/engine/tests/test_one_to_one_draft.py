"""Draft a 1:1's summary and actions (engine/work/one_to_one.py, ADR 0277): names taken out before the model reads the talk, the code's
checks on a draft, and the seed row, cases and bar the prompt needs. No model is called here; the eval does that
(`engine eval one_to_one_draft`)."""

import json

import pytest

from engine.core import db
from engine.work import one_to_one as oto
from engine.work.ask import Names

NAMES = Names(["Aarav Mehta"], ["Ritu Kale", "Neha Pawar", "Farhan Sheikh"])
TALK = "Ritu Kale said Aarav needs practice; Neha will ask Farhan about the scanner. " * 2


def good(**over):
    out = {
        "summary": "The educator says the games worked. The papers are late.",
        "actions": [{"title": "Upload the papers", "who": "educator", "due_in_days": 4}],
        "unclear": [],
    }
    return {**out, **over}


def test_no_name_reaches_the_model():
    seen = {}

    def model(vars_, version):
        seen.update(vars_)
        return good()

    oto.draft(model, TALK, "Ritu Kale", "Neha Pawar", "Monday 21 December 2026", NAMES)
    words = seen["words"]
    assert (
        "the educator said a child needs practice" in words
        and "the coordinator will ask a colleague" in words
    )
    assert not any(n.lower() in words.lower() for n in ("ritu", "kale", "aarav", "neha", "farhan"))


@pytest.mark.parametrize(
    ("draft", "why"),
    [
        (good(summary=""), "no summary"),
        (good(actions=[{"title": "Upload", "who": "parent", "due_in_days": 1}]), "no owner"),
        (good(actions=[{"title": "Upload", "who": "educator", "due_in_days": 400}]), "days ahead"),
        (good(actions=[{"title": "", "who": "educator", "due_in_days": None}]), "no title"),
        (good(summary="Aarav is late."), "names a child"),
        (good(actions=[{"title": "Call Farhan", "who": "coordinator", "due_in_days": 1}]), "member of staff"),
        (good(actions=[{"title": "A", "who": "educator", "due_in_days": 1}] * 13), "more than"),
    ],
)
def test_a_draft_that_breaks_a_rule_is_refused_in_words(draft, why):
    with pytest.raises(oto.Refused, match=why):
        oto.draft(lambda v, n: draft, TALK, "Ritu Kale", "Neha Pawar", "today", NAMES)


def test_a_good_draft_is_given_back_and_no_actions_is_fine():
    got = oto.draft(lambda v, n: good(actions=[]), TALK, "Ritu Kale", "Neha Pawar", "today", NAMES)
    assert got == {"summary": good()["summary"], "actions": [], "unclear": []}


def test_too_few_words_are_refused_before_any_model():
    def model(v, n):
        raise AssertionError("no model for too few words")

    with pytest.raises(oto.Refused, match="too few words"):
        oto.draft(model, "hello", "Ritu Kale", "Neha Pawar", "today", NAMES)


def test_the_seed_holds_its_row_its_cases_and_its_bar():
    seed = db.REPO_ROOT / "supabase" / "seed"
    rows = [
        r for r in json.loads((seed / "prompts.json").read_text())["prompts"] if r["purpose"] == oto.PURPOSE
    ]
    # on since its eval met the bar: 6/6, engine-eval run 50969344229 (22 Dec 2026); low effort, a person waits for it
    assert [(r["version"], r["active"], r.get("effort")) for r in rows] == [(1, True, "low")]
    text = (seed / rows[0]["text_file"]).read_text()
    assert all(text.count(v) == 1 for v in ("{{words}}", "{{today}}", "{{max_actions}}", "{{max_days}}"))
    gold = json.loads((seed / "one_to_one_draft_gold.json").read_text())
    assert len({c["id"] for c in gold["cases"]}) == len(gold["cases"]) == 6
    for c in gold["cases"]:  # a case's talk names only its made-up people
        assert c["with"] in gold["staff"] and c["held_by"] in gold["staff"]
    bars = [
        t
        for t in json.loads((seed / "thresholds.json").read_text())["thresholds"]
        if t["key"] == f"eval.{oto.PURPOSE}.passed"
    ]
    assert [b["value"] for b in bars] == [1]


@pytest.fixture
def client(monkeypatch):
    from fastapi.testclient import TestClient

    from engine.api import deps
    from engine.api.app import app
    from tests import parent_desk_rows as desk

    with db.connect() as c:
        s = desk.a_desk_school(c)
        # the seed switches v1 on (PR 1789): the refusal is proved with the prompt switched off here (rolled back after)
        c.execute("update prompt set active = false where purpose = %s", (oto.PURPOSE,))
        monkeypatch.setenv("TENANT_SLUG", s["slug"])
        monkeypatch.setenv("ENGINE_KEY", "test-engine-key")
        monkeypatch.setattr(
            c, "commit", lambda: None
        )  # the route commits its flow_run row; the test rolls back
        app.dependency_overrides[deps.get_conn] = lambda: c
        try:
            with TestClient(app) as cl:
                yield cl
        finally:
            app.dependency_overrides.pop(deps.get_conn, None)
            c.rollback()


def test_the_route_answers_503_while_the_prompt_is_inactive_and_refuses_too_few_words(client):
    key = {"X-Engine-Key": "test-engine-key"}
    got = client.post(
        "/work/one-to-one/draft",
        json={"words": TALK, "with_name": "Ritu Kale", "held_name": "Neha Pawar"},
        headers=key,
    )
    assert got.status_code == 503 and "not switched on" in got.json()["detail"]
    got = client.post("/work/one-to-one/draft", json={"words": "hi"}, headers=key)
    assert got.status_code == 422 and "too few words" in got.json()["detail"]
    assert client.post("/work/one-to-one/draft", json={"words": TALK}).status_code in (401, 403)
