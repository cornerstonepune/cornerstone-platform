"""Access to signing a lesson in the Curriculum Studio (#1396, ADR 0200, ADR 0211): only the subject's named signer signs
before educators (anyone else, and anyone without the `curriculum` right, is refused and nothing is written); there is no
way to sign more than the one lesson named; and a signature on a lesson changed since it was read is refused."""

import os

import pytest

from tests import rows, studio_rows
from tests.api.test_studio_lesson_routes import H, _checked, _lesson, _person, _rules, _state
from tests.api.test_studio_lesson_routes import engine as engine  # the lesson routes' fixture

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _sign(client, email, build, code="TST-L2", **over):
    read = _lesson(client, email, build, code).json().get("lesson", {}).get("signing") or {
        "version": 1,
        "seen": "",  # a person refused the page never read it
    }
    body = {
        "actor": email,
        "build": build,
        "lesson": code,
        "version": read["version"],
        "seen": read["seen"],
        **over,
    }
    return client.post("/studio/lessons/sign", headers=H, json=body)


def _statuses(conn):
    return {
        r["code"]: r["status"]
        for r in conn.execute(
            "select code, status from lesson where tenant_id = %s and code like 'TST-L%%'",
            (rows.tenant(conn),),
        )
    }


@pytest.mark.parametrize("who", ["lead", "office", "stranger"])
def test_before_educators_no_one_but_the_named_signer_signs_and_nothing_is_written(engine, who):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _rules(conn, True)
    actor = {
        "lead": lambda: _person(conn)[1],
        "office": lambda: _person(conn, "office")[1],
        "stranger": lambda: "nobody@cornerstone.test",
    }[who]()
    before = _statuses(conn)
    got = client.post(
        "/studio/lessons/sign",
        headers=H,
        json={"actor": actor, "build": made["id"], "lesson": "TST-L2", "version": 1, "seen": ""},
    )
    assert got.status_code == 403, got.text
    assert _statuses(conn) == before


def test_a_signature_signs_the_one_lesson_named_and_no_body_signs_more(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _checked(conn)  # TST-L1 waits too
    _, email = _rules(conn, True)
    many = client.post(
        "/studio/lessons/sign",
        headers=H,
        json={"actor": email, "build": made["id"], "lesson": ["TST-L1", "TST-L2"], "version": 1},
    )
    assert many.status_code == 422
    assert _sign(client, email, made["id"]).status_code == 200
    assert _statuses(conn)["TST-L1"] == "checked"
    assert {p for p in client.app.openapi()["paths"] if "sign" in p} >= {"/studio/lessons/sign"}
    assert not [p for p in client.app.openapi()["paths"] if "studio" in p and "sign" in p and "all" in p]


def test_a_signature_on_a_lesson_changed_since_it_was_read_is_refused(engine):
    client, conn = engine
    made = studio_rows.a_build(conn)
    _, email = _rules(conn, True)
    read = _lesson(client, email, made["id"]).json()["lesson"]["signing"]
    conn.execute(
        "update lesson set response = 'Changed elsewhere' where tenant_id = %s and code = 'TST-L2'",
        (rows.tenant(conn),),
    )
    got = client.post(
        "/studio/lessons/sign",
        headers=H,
        json={
            "actor": email,
            "build": made["id"],
            "lesson": "TST-L2",
            "version": read["version"],
            "seen": read["seen"],
        },
    )
    assert got.status_code == 409, got.text
    assert _state(conn)["status"] == "checked"
    assert _sign(client, email, made["id"], version=read["version"] + 1).status_code == 409
    assert _state(conn)["status"] == "checked"
