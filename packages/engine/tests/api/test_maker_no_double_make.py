"""Make pressed again for the same papers gives back the copies already made (live, 17 Dec 2026: the page was slow to
answer, the educator pressed Make four times, and each press, a new form token, printed every child's paper again)."""

import os

import pytest

from tests.api.test_maker_routes import (  # noqa: F401  (its fixtures)
    HEADERS,
    SECTION,
    _batch,
    client,
    conn,
    kids,
)

pytestmark = [
    pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)"),
    pytest.mark.usefixtures("forgets_what_it_commits"),
]


def test_make_pressed_again_with_a_new_form_gives_back_the_same_papers(client, kids, conn):  # noqa: F811
    plan = client.post("/papers/plan", headers=HEADERS, json=_batch(kids))
    assert plan.status_code == 200, plan.text
    first = client.post(
        "/papers/make",
        headers=HEADERS,
        json=_batch(kids, by="educator@school.test", once="form-1", seen=plan.json()["seen"]),
    )
    assert first.status_code == 200, first.text
    again = client.post(
        "/papers/make",
        headers=HEADERS,
        json=_batch(kids, by="educator@school.test", once="form-2", seen=plan.json()["seen"]),
    )
    assert again.status_code == 200, again.text
    assert again.json()["qrs"] == first.json()["qrs"] and again.json()["already"] is True, (
        "the same papers, not new copies"
    )
    n = conn.execute(
        "select count(*) as n from sheet_instance si join child_now c on c.id = si.child_id"
        " where c.section = %s and si.print_status <> 'void'",
        (SECTION,),
    ).fetchone()["n"]
    assert n == 2
