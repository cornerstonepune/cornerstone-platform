"""What the Studio's run tests share (ADR 0211, #1393): the `engine` fixture, where the website's calls and the background
work run on the test's own transaction (rolled back), the model faked at its adapter (`llm.generate`), and the calls a
person makes from the run page. The rows are tests/studio_rows.py's."""

import json
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient

from engine.adapters import llm
from engine.api import deps
from engine.api.app import app
from engine.core import db, settings
from engine.core.staff_write import grant
from tests import rows, studio_rows
from tests.test_curriculum_lessons import PASS, fail, good

KEY = "test-engine-key"
H = {"X-Engine-Key": KEY}


@pytest.fixture
def engine(monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", KEY)
    with db.connect() as conn:

        class Shared:
            """The background work's own connection is the test's transaction: a commit keeps nothing past the test
            but marks a savepoint, and a rollback goes back to the last one, as a real one goes back to the last commit."""

            def __getattr__(self, name):
                return getattr(conn, name)

            def commit(self):
                conn.execute("savepoint studio_work")

            def rollback(self):
                conn.execute("rollback to savepoint studio_work")

        def shared():
            conn.execute("savepoint studio_work")
            yield Shared()

        monkeypatch.setattr(db, "connect", contextmanager(shared))
        app.dependency_overrides[deps.get_conn] = lambda: conn
        try:
            with TestClient(app) as client:
                yield client, conn
        finally:
            app.dependency_overrides.clear()
            conn.rollback()


def _lead(conn, role="curriculum_lead"):
    sid, email = rows.a_member_of_staff(conn)
    grant(conn, rows.tenant(conn), sid, role, settings.school_today(conn), "test")
    return email


def _in_scope(conn):
    """The build's grade is in the school's curriculum scope, as maths G1-G4 are."""
    conn.execute(
        "update config set value = jsonb_set(value, '{grades}', (value -> 'grades') || %s::jsonb)"
        " where tenant_id = %s and key = 'curriculum.scope'",
        (json.dumps([studio_rows.GRADE]), rows.tenant(conn)),
    )


def _estimate(client, email, build, step, **params):
    return client.get(
        f"/studio/builds/{build}/steps/{step}/estimate", headers=H, params={"actor": email, **params}
    )


def _priced(conn, inr=3):
    """Every model a call costs `inr` rupees, as measured."""
    conn.execute(
        "insert into config (tenant_id, key, value) values (%s, 'skill.measured_inr_per_call', %s)"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (
            rows.tenant(conn),
            json.dumps({m: inr for m in ("claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-4-5")}),
        ),
    )


def _waiting_for_a_lesson(conn, *codes):
    """Objectives of the build placed in unit TST-U1 with no lesson yet."""
    for i, code in enumerate(codes, 5):
        conn.execute(
            "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source,"
            " unit_code, unit_ord) values (%s, %s, %s, 'Maths', %s, 'u', 'adds two numbers', 's', 'machine', 'TST-U1', %s)",
            (rows.tenant(conn), code, studio_rows.GRADE, studio_rows.SUBJECT, i),
        )


def _start(client, email, build, step, only=None):
    return client.post(
        "/studio/runs", headers=H, json={"actor": email, "build": build, "step": step, "only": only or []}
    )


def _step(client, email, build, key):
    got = client.get(f"/studio/builds/{build}", headers=H, params={"actor": email})
    assert got.status_code == 200, got.text
    return next(s for s in got.json()["build"]["steps"] if s["key"] == key)


def model(monkeypatch, refuse=(), during=None):
    """The model, faked at its adapter: a lesson that meets the skill for each objective, passed by the checker unless
    its objective is in `refuse`; `during(about)` runs as each objective's lesson is asked for. Returns what was asked."""
    asked: list[tuple[str, str]] = []

    def generate(conn, purpose, variables, version=None, stage=None, about="", **_):
        asked.append((about, purpose))
        if purpose == "statement_match":  # step 4: every statement meets the build's third objective
            return {
                "matches": [
                    {"objective_code": "TST-LO-3", "relation": "meets", "confidence": 0.9, "reason": "r"}
                ]
            }
        if purpose == "skill.question-objective.validate":
            return PASS
        if purpose.endswith(".validate"):
            return fail("the doing runs long") if about in refuse else PASS
        if during:
            during(about)
        return good(lo=about)

    monkeypatch.setattr(llm, "generate", generate)
    return asked


def _running(conn, build, step):
    return conn.execute(
        "select id::text from flow_run where flow = 'curriculum.studio' and status = 'running'"
        " and request ->> 'build' = %s and request ->> 'step' = %s",
        (build, step),
    ).fetchone()["id"]


def _a_kind_of_question(conn, lo, kind="TST-KIND"):
    """A kind of question of the build's grade (skill set TST-KIND, template TST-KIND.T, three active questions) whose
    skill's registry skill sits over objective `lo` alone, made here in a unit heading of its own."""
    t = rows.tenant(conn)
    conn.execute(
        "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source)"
        " values (%s, %s, %s, 'Maths', %s, %s, 'adds two numbers', 's', 'machine')",
        (t, lo, studio_rows.GRADE, studio_rows.SUBJECT, f"questions {kind}"),
    )
    registry = rows.a_registry_skill(conn, t, "NUM.OPS.01" if kind == "TST-KIND" else "NUM.OPS.02")
    conn.execute(
        "insert into topic (tenant_id, code, subject_code, name, ord) values (%s, 'TST-TOPIC', %s, 'Adding', 99)"
        " on conflict do nothing",
        (t, studio_rows.SUBJECT),
    )
    conn.execute(
        "insert into skill (tenant_id, code, rung_code, name, learning_objective, difficulty, grade, descriptor,"
        " topic_code, registry_codes) values (%s, %s, %s, 'Kind', 'adds', '{}', %s, 'adds', 'TST-TOPIC', %s)",
        (t, kind, f"{kind}-RUNG", studio_rows.GRADE, [registry]),
    )
    conn.execute(
        "insert into learning_objective_skill (tenant_id, lo_code, skill_code) values (%s, %s, %s)",
        (t, lo, registry),
    )
    for k in range(3):
        conn.execute(
            "insert into item (tenant_id, item_key, template, rung_code, skill_codes, signal, fmt, spec, responses,"
            " skill_set_code, difficulty) values (%s, %s, %s, %s, %s, 'Procedural', 'bare_sum', %s, %s, %s, 'Easy')",
            (
                t,
                f"tst/{kind}/{k}",
                f"{kind}.T",
                f"{kind}-RUNG",
                [registry],
                json.dumps({"op": "+", "a": 2 + k, "b": 3}),
                json.dumps([{"rid": "a", "answer": 5 + k}]),
                kind,
            ),
        )
