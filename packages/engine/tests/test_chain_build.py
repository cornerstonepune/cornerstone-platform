"""The run's fixed promises, with a stub asker: no test calls a model."""

import os

import pytest

from engine.core import db
from engine.w1_bank import chain_build
from tests.rows import tenant

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
LINE = "Addition facts within 20"
UNIT = {"lines": [{"text": LINE, "sub_unit": "Addition & Subtraction", "order": 1}], "ncert": []}


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def test_the_estimate_is_rupees_and_calls_no_model(conn):
    assert 0 < chain_build.estimate(conn, tenant(conn), UNIT, "G1", "NUM") < 300


def test_no_call_is_made_at_the_ceiling(conn):
    calls = []

    def ask(*a):
        calls.append(a)
        return {}

    with pytest.raises(chain_build.CeilingError):
        chain_build.build(conn, tenant(conn), UNIT, "G1", "NUM", ask, lambda: 300.0, 300.0)
    assert calls == []


def test_a_line_whose_replies_are_off_the_form_is_held_after_two_attempts_and_never_passed(conn):
    calls = []

    def ask(purpose, variables, about):
        calls.append(purpose)
        return {"_refused": "not a reply"}

    r = chain_build.build(conn, tenant(conn), UNIT, "G1", "NUM", ask, lambda: 0.0, 300.0)
    assert r["objectives"] == [] and [h["source"] for h in r["held"]] == [LINE]
    assert len(calls) == 2


def test_the_run_writes_no_objective_row(conn):
    count = "select count(*) n from learning_objective"
    before = conn.execute(count).fetchone()["n"]
    chain_build.build(conn, tenant(conn), UNIT, "G1", "NUM", lambda *a: {"_refused": "x"}, lambda: 0.0, 300.0)
    assert conn.execute(count).fetchone()["n"] == before
