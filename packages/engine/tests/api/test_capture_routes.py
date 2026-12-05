"""N3/N9 over HTTP: /ingest, /mark, /commit. Each test proves three things a shallow "assert 200"
would miss: the route calls the real engine function with the request's own values (not a typo'd
argument order), a repeat with the same Idempotency-Key does not call it twice, and the route is
actually behind the auth dependency rather than merely defining one nobody attached."""

import os

import pytest
from fastapi.testclient import TestClient

from engine.api import deps
from engine.api.app import app
from engine.core import db
from engine.w3_read import again, keys, legacy, marking, naming, profiles

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

KEY = "test-engine-key"
HEADERS = {"X-Engine-Key": KEY}


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


@pytest.fixture
def client(conn, monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", KEY)
    app.dependency_overrides[deps.get_conn] = lambda: (yield conn)
    app.dependency_overrides[deps.get_tenant_id] = lambda: conn.execute(
        "select id from tenant where slug = %s", (db.tenant_slug(),)
    ).fetchone()["id"]
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


# ---- /ingest


def test_ingest_calls_import_scan_with_the_requests_own_values(client, monkeypatch):
    seen = []
    monkeypatch.setattr(
        legacy,
        "import_scan",
        lambda conn, path, paper, child, actor, pages=None, masks=None: (
            seen.append((path, paper, child, actor, pages, masks))
            or {"capture_id": "cap-1", "pages": 2, "results": [1, 2], "unmatched": [], "notes": []}
        ),
    )
    r = client.post(
        "/ingest",
        headers=HEADERS,
        json={
            "path": "/scans/a.pdf",
            "paper_code": "P1",
            "child_id": "c1",
            "actor": "aseem",
            "pages": [1, 2],
            "masks": {"1": 0.2},
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body == {
        "capture_id": "cap-1",
        "pages": 2,
        "n_results": 2,
        "n_unmatched": 0,
        "n_notes": 0,
        "already": False,
    }
    assert seen == [("/scans/a.pdf", "P1", "c1", "aseem", [1, 2], {1: 0.2})]


def test_ingest_with_the_same_idempotency_key_does_not_call_import_scan_again(client, monkeypatch):
    calls = []
    monkeypatch.setattr(
        legacy,
        "import_scan",
        lambda conn, *a, **k: (
            calls.append(1)
            or {"capture_id": "cap-2", "pages": 1, "results": [], "unmatched": [], "notes": []}
        ),
    )
    body = {"path": "/scans/b.pdf", "paper_code": "P1", "child_id": "c1", "actor": "aseem"}
    headers = {**HEADERS, "Idempotency-Key": "same-key"}

    first = client.post("/ingest", headers=headers, json=body)
    second = client.post("/ingest", headers=headers, json=body)

    assert len(calls) == 1
    assert first.json()["already"] is False
    assert second.json()["already"] is True
    assert second.json()["capture_id"] == first.json()["capture_id"]


def test_ingest_a_call_already_in_flight_is_a_409_not_an_unhandled_500(client, conn, monkeypatch):
    """test_idempotency.py proves run_idempotent raises InProgress; this proves that exception
    actually reaches the caller as a clean 409 through the real FastAPI exception-handling path,
    not a stack trace — the two are not the same claim, and only one of them was tested before."""
    tenant_id = conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
    conn.execute(
        "insert into flow_run (tenant_id, flow, trigger, idempotency_key, status)"
        " values (%s,'ingest','http','stuck','running')",
        (tenant_id,),
    )
    monkeypatch.setattr(legacy, "import_scan", lambda *a, **k: pytest.fail("must not be called"))

    r = client.post(
        "/ingest",
        headers={**HEADERS, "Idempotency-Key": "stuck"},
        json={
            "path": "/scans/c.pdf",
            "paper_code": "P1",
            "child_id": "c1",
            "actor": "aseem",
        },
    )

    assert r.status_code == 409
    assert "stuck" in r.json()["detail"]


def test_ingest_refuses_without_the_engine_key(client, monkeypatch):
    monkeypatch.setattr(legacy, "import_scan", lambda *a, **k: pytest.fail("must not be called"))
    r = client.post("/ingest", json={"path": "x", "paper_code": "P1", "child_id": "c1", "actor": "a"})
    assert r.status_code == 401


def test_ingest_rejects_a_malformed_body_before_touching_the_database(client, monkeypatch):
    monkeypatch.setattr(legacy, "import_scan", lambda *a, **k: pytest.fail("must not be called"))
    r = client.post("/ingest", headers=HEADERS, json={"path": "x"})  # missing required fields
    assert r.status_code == 422


# ---- /mark


def test_mark_calls_remark_for_the_requested_child(client, monkeypatch):
    seen = []
    monkeypatch.setattr(again, "remark", lambda conn, child_id: seen.append(child_id) or 3)
    r = client.post("/mark", headers=HEADERS, json={"child_id": "c9"})
    assert r.status_code == 200 and r.json() == {"changed": 3, "already": False}
    assert seen == ["c9"]


def test_mark_with_the_same_key_does_not_remark_twice(client, monkeypatch):
    calls = []
    monkeypatch.setattr(again, "remark", lambda conn, child_id: calls.append(1) or len(calls))
    headers = {**HEADERS, "Idempotency-Key": "mk1"}
    client.post("/mark", headers=headers, json={"child_id": "c9"})
    r2 = client.post("/mark", headers=headers, json={"child_id": "c9"})
    assert len(calls) == 1
    assert r2.json()["already"] is True


# ---- /commit


def test_commit_calls_confirm_with_child_and_actor(client, monkeypatch):
    seen = []
    monkeypatch.setattr(marking, "confirm", lambda conn, child_id, by: seen.append((child_id, by)) or 5)
    r = client.post("/commit", headers=HEADERS, json={"child_id": "c1", "by": "aseem"})
    assert r.status_code == 200 and r.json() == {"confirmed": 5, "already": False}
    assert seen == [("c1", "aseem")]


def test_commit_with_the_same_key_does_not_confirm_twice(client, monkeypatch):
    calls = []
    monkeypatch.setattr(marking, "confirm", lambda conn, child_id, by: calls.append(1) or len(calls))
    headers = {**HEADERS, "Idempotency-Key": "cm1"}
    client.post("/commit", headers=headers, json={"child_id": "c1", "by": "aseem"})
    r2 = client.post("/commit", headers=headers, json={"child_id": "c1", "by": "aseem"})
    assert len(calls) == 1
    assert r2.json()["already"] is True


def test_commit_a_different_child_with_the_same_explicit_key_still_only_runs_once_per_key(
    client, monkeypatch
):
    """Documents the actual contract: the key, not the body, is the identity. A caller that reuses
    a key across genuinely different requests gets the first request's result — this is why every
    route derives its default key from the body, and why a caller supplying its own key is
    responsible for making it unique per real event."""
    calls = []
    monkeypatch.setattr(marking, "confirm", lambda conn, child_id, by: calls.append(child_id) or len(calls))
    headers = {**HEADERS, "Idempotency-Key": "reused"}
    r1 = client.post("/commit", headers=headers, json={"child_id": "c1", "by": "aseem"})
    r2 = client.post("/commit", headers=headers, json={"child_id": "c2", "by": "aseem"})
    assert calls == ["c1"]  # c2 never reached confirm()
    assert r1.json()["already"] is False and r2.json()["already"] is True
    assert r2.json()["confirmed"] == r1.json()["confirmed"] == 1  # c2's request got c1's stored result


# ---- naming a mistake (goals/j2-name-the-mistake.yaml)


def test_a_papers_unexplained_wrong_answers_come_with_jevs_shortlist(client, monkeypatch):
    seen = []
    listed = {
        "r1": {"answer": "93", "shortlist": [["NONE", 0.7]], "options": ["M_NOCARRY", "NONE"], "why": ""}
    }
    monkeypatch.setattr(naming, "unnamed", lambda conn, capture_id: seen.append(capture_id) or listed)
    r = client.get("/capture/cap-1/mistakes", headers=HEADERS)
    assert r.status_code == 200 and r.json() == listed and seen == ["cap-1"]
    assert client.get("/capture/cap-1/mistakes").status_code == 401


def test_a_person_names_a_mistake_and_a_refusal_says_why(client, monkeypatch):
    seen = []

    def name(conn, result_id, code, by, proposed):
        seen.append((result_id, code, by, proposed))
        if code == "M_SMALL_FROM_LARGE":
            raise ValueError("'M_SMALL_FROM_LARGE' is not a named mistake of '+', nor NONE")
        return {"code": code, "answer": "93"}

    monkeypatch.setattr(naming, "name_mistake", name)
    body = {"result_id": "r1", "code": "M_CARRY_SKIP", "by": "aseem", "proposed": [["M_CARRY_SKIP", 0.5]]}
    r = client.post("/capture/mistake", headers=HEADERS, json=body)
    assert r.status_code == 200 and r.json() == {"code": "M_CARRY_SKIP", "answer": "93"}
    assert seen == [("r1", "M_CARRY_SKIP", "aseem", [["M_CARRY_SKIP", 0.5]])]
    r = client.post("/capture/mistake", headers=HEADERS, json={**body, "code": "M_SMALL_FROM_LARGE"})
    assert r.status_code == 409 and "not a named mistake" in r.json()["detail"]


def test_a_correction_the_engine_refuses_is_a_409_with_its_reason_not_a_500(client):
    r = client.post(
        "/capture/correct",
        headers=HEADERS,
        json={
            "result_id": "00000000-0000-0000-0000-000000000000",
            "human_read": "44",
            "by": "tester@example.org",
        },
    )
    assert r.status_code == 409 and "no answer" in r.json()["detail"]


def test_a_correction_and_a_sign_off_both_reach_the_notebook_with_nothing_to_rebuild(client, monkeypatch):
    """ADR 0032: every check changes that child's next read. The website corrects through /capture/correct and, after a
    sign-off, asks /capture/trusted. The notebook is built from the checks whenever it is read (CP-27 group 6: it is no
    longer stored), so neither route has a notebook to rebuild; that a check reaches the child's next read is
    `test_profiles.test_a_check_changes_the_notebook_of_the_child_checked_and_no_other`."""
    calls = []
    assert not hasattr(profiles, "refresh")
    monkeypatch.setattr(again, "trusted", lambda conn: calls.append("trusted") or 0)
    monkeypatch.setattr(
        marking,
        "correct",
        lambda conn, rid, read, by, once=False: {"status": "correct", "codes": [], "was": "4", "now": read},
    )
    assert client.post("/capture/trusted", headers=HEADERS).json() == {"marked_again": 0}
    body = {"result_id": "r1", "human_read": "44", "by": "tester@example.org"}
    assert client.post("/capture/correct", headers=HEADERS, json=body).status_code == 200
    assert calls == ["trusted", "trusted"]


# ---- the right answer (goals/s26-the-right-answer-shown-and-corrected.yaml)


def test_a_right_answer_is_changed_from_one_answer_and_a_refusal_is_a_409_in_codes_words(client, monkeypatch):
    seen = []
    kept = ["legacy/P/4b", "wrong", "a person's; the new right answer marks its reading, 78, correct"]
    done = {
        "was": "80",
        "now": "78",
        "changed": [["legacy/P/4b", "wrong", "correct"]],
        "left": [kept],
        "unseen": 0,
    }
    monkeypatch.setattr(
        keys, "change_from", lambda conn, rid, answer, by: seen.append((rid, answer, by)) or done
    )
    body = {"result_id": "r1", "answer": "78", "by": "neha@school"}
    r = client.post("/paper/key", headers=HEADERS, json=body)
    assert r.status_code == 200 and r.json() == done and seen == [("r1", "78", "neha@school")]

    def refuse(*_):
        raise ValueError("48 + 35 is 83, so 78 cannot be its right answer")

    monkeypatch.setattr(keys, "change_from", refuse)
    r = client.post("/paper/key", headers=HEADERS, json=body)
    assert r.status_code == 409 and r.json()["detail"] == "48 + 35 is 83, so 78 cannot be its right answer"
    assert client.post("/paper/key", json=body).status_code == 401


def test_each_answer_on_a_paper_comes_with_its_right_answer_as_stored(client, monkeypatch):
    shown = [{"id": "r1", "slot": "4a", "right": "83", "was": None, "by": None, "at": None}]
    monkeypatch.setattr(keys, "shown", lambda conn, capture: shown if capture == "cap-1" else [])
    r = client.get("/capture/cap-1/keys", headers=HEADERS)
    assert r.status_code == 200 and r.json() == {"r1": shown[0]}


# ---- a check earns its kind trust: what that trust settles is marked again at once


def test_a_check_or_a_sign_off_marks_again_what_trust_now_settles(client, conn, monkeypatch):
    """Nimish, 2026-10-10: "the number of data points that we then need to validate becomes lower". A person's check is
    what earns a kind of question its trust (ADR 0032), so each one marks again, at once, every answer that trust now
    settles (`again.trusted`): a reading they type (`/capture/correct`), or a paper they sign off, after which the
    website asks `/capture/trusted`."""
    from tests.rows import a_read_paper

    calls = []
    monkeypatch.setattr(again, "trusted", lambda c: calls.append(c is conn) or 2)
    paper = a_read_paper(conn, [{"status": "needs_teacher", "read": "35"}])
    r = client.post(
        "/capture/correct",
        json={"result_id": str(paper["results"][0]), "human_read": "35", "by": "tester@example.org"},
        headers=HEADERS,
    )
    assert r.status_code == 200, r.text
    assert calls == [True], "a typed reading marks again what trust settles, on the same connection"
    r = client.post("/capture/trusted", json={}, headers=HEADERS)
    assert r.status_code == 200, r.text
    assert r.json() == {"marked_again": 2} and calls == [True, True]
