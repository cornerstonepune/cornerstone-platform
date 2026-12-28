"""Papers whose questions a person already chose (`maker.make_listed`, the January 2027 evaluations): made with exactly
those questions, waiting for approval, once however often the list is sent; and a wrong list makes nothing."""

import os

import pytest
from fastapi.testclient import TestClient

from engine.api.app import app
from engine.api.deps import get_conn
from engine.core import db
from engine.w2_print import edit_paper, maker
from tests.rows import a_child_in

SECTION, WEEK, BY = "LISTEDTEST", "2091-W05", "owner@school.test"
NOBODY = "00000000-0000-0000-0000-000000000000"


@pytest.fixture
def conn():
    if not os.getenv("DATABASE_URL"):
        pytest.skip("needs DATABASE_URL (see .env.example)")
    with db.connect() as c:
        yield c
        c.rollback()


@pytest.fixture
def listed(conn):
    tenant = conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
    child = str(a_child_in(conn, SECTION, "G2", "4", tenant))
    ids = [
        str(r["id"])
        for code in ("DIV.GROUPS", "GEO.SYM.LINES")
        for r in conn.execute(
            "select id from drawable_item where skill_set_code = %s order by item_key desc limit 2", (code,)
        ).fetchall()
    ]
    return child, {
        "child": child,
        "week": WEEK,
        "kind": "evaluation",
        "title": "Numbers and groups",
        "group": "Paper 1",
        "items": ids,
    }


def _papers(conn, child):
    return conn.execute(
        "select si.qr_code, si.key, si.kind, si.print_status, si.approved_by, t.item_ids::text[] as ids from sheet_instance si"
        " join sheet_template t on t.id = si.sheet_template_id where si.child_id = %s",
        (child,),
    ).fetchall()


def test_a_listed_paper_holds_its_questions_in_order_and_waits_and_is_made_once(conn, listed):
    child, paper = listed
    out = maker.make_listed(conn, [paper], BY)
    (row,) = _papers(conn, child)
    assert out == {"made": [row["qr_code"]], "already": []}
    assert row["ids"] == paper["items"]
    assert (row["kind"], row["print_status"], row["approved_by"]) == ("evaluation", "new", None)
    assert [a["name"] for a in row["key"]["areas"]] == ["Paper 1"], (
        "a class's papers of one group are one assessment"
    )
    seen = conn.execute("select count(*) as n from item_exposure where child_id = %s", (child,)).fetchone()[
        "n"
    ]
    assert seen == 0, "a paper nobody approved is given to no one"

    assert maker.make_listed(conn, [paper], BY) == {"made": [], "already": [row["qr_code"]]}
    assert edit_paper.approve(conn, row["qr_code"], BY)["approved_by"] == BY


def test_a_list_naming_no_such_child_or_question_is_refused(conn, listed):
    _, paper = listed
    with pytest.raises(ValueError, match="not on the roll"):
        maker.make_listed(conn, [{**paper, "child": NOBODY}], BY)
    with pytest.raises(ValueError, match="questions are ready"):
        maker.make_listed(conn, [{**paper, "items": [NOBODY]}], BY)


def test_the_route_makes_them_and_refuses_a_wrong_list_or_a_caller_without_the_key(conn, listed, monkeypatch):
    child, paper = listed
    monkeypatch.setenv("ENGINE_KEY", "k")
    app.dependency_overrides[get_conn] = lambda: conn
    try:
        web, key = TestClient(app), {"X-Engine-Key": "k"}
        body = {"by": BY, "papers": [paper]}
        assert web.post("/papers/listed", json=body).status_code == 401
        wrong = {"by": BY, "papers": [{**paper, "items": [NOBODY]}]}
        assert web.post("/papers/listed", json=wrong, headers=key).status_code == 409
        assert _papers(conn, child) == []
        made = web.post("/papers/listed", json=body, headers=key).json()["made"]
        assert made == [r["qr_code"] for r in _papers(conn, child)]
    finally:
        app.dependency_overrides.pop(get_conn, None)
