"""The objective web (ADR 0223): links between objectives are proposed by code, trace to their run, never loop, and are
checked only by someone other than their maker."""

import os
import uuid

import psycopg
import pytest

from engine.core import db
from engine.curriculum import web

CFG = {
    "lanes": [["count", "Counting"], ["pv", "Place value"], ["written", "Written methods"]],
    "lane_rules": [["on paper", "written"], ["tens and ones|hundreds, tens", "pv"], ["count", "count"]],
    "cross": {"pv": ["count"], "written": ["pv"]},
    "same_idea_overlap": 0.2,
    "same_idea_overlap_no_range": 0.4,
    "smallest_range": 20,
}


def node(code, grade, title):
    return web.Node(code, grade, title, web.lane_of(title, CFG["lane_rules"]), web.top_number(title))


NODES = {
    n.code: n
    for n in [
        node("A", 1, "Counts objects up to 20"),
        node("B", 1, "Shows a 2-digit number as tens and ones"),
        node("C", 2, "Shows a 3-digit number as hundreds, tens and ones"),
        node("D", 2, "Adds two 3-digit numbers on paper"),
        node("E", 3, "Shows a 2-digit number as tens and ones with blocks"),
    ]
}


def test_numbers_and_lanes_are_read_from_the_words():
    assert [
        web.top_number(t)
        for t in ("up to 1,000", "a 4-digit number", "within 20", "a 2-digit number", "beyond 100")
    ] == [1000, 10000, 20, 100, 200]
    assert web.lane_of("Adds on paper", CFG["lane_rules"]) == "written"
    assert web.lane_of("Sings a song", CFG["lane_rules"]) is None


def test_each_objective_needs_the_step_before_it_in_its_lane_and_the_lanes_it_builds_on():
    got = {(x.from_code, x.to_code, x.kind) for x in web.propose(NODES, CFG)}
    assert ("C", "B", "needs") in got, "same lane, earlier grade"
    assert ("B", "A", "needs") in got, "place value needs counting first"
    assert ("D", "C", "needs") in got, "written methods need place value at its numbers"
    assert ("E", "B", "same_idea") in got, "a later objective with no bigger numbers is the same idea again"
    assert not web.faults(NODES, web.propose(NODES, CFG))["loops"]
    assert not web.faults(NODES, web.propose(NODES, CFG))["later_grade"]


def test_faults_name_a_loop_and_a_need_in_a_later_grade():
    bad = [web.Link("A", "B", "needs", ""), web.Link("B", "A", "needs", ""), web.Link("B", "C", "needs", "")]
    f = web.faults(NODES, bad)
    assert f["loops"] and f["later_grade"] == ["B needs C"] and "D" in f["no_link"]


@pytest.fixture
def world():
    if not os.getenv("DATABASE_URL"):
        pytest.skip("needs DATABASE_URL (see .env.example)")
    with db.connect() as c:
        t = c.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
        tag = uuid.uuid4().hex[:6].upper()
        band = f"Z{tag[:3]}"
        c.execute(
            "insert into grade (tenant_id, code, name, ord) values (%s, %s, 'Placeholder grade', 900)",
            (t, band),
        )
        codes = {}
        for k, n in NODES.items():
            codes[k] = f"LO-{tag}-{k}"
            c.execute(
                "insert into learning_objective (tenant_id, code, band, subject, unit, title, signal)"
                " values (%s, %s, %s, 'Maths', 'Number', %s, 'Foundational')",
                (t, codes[k], band, n.title),
            )
        w = web.Web(
            "test", {codes[k]: web.Node(codes[k], n.grade, n.title, n.lane, n.top) for k, n in NODES.items()}
        )
        w.links = [
            web.Link(codes[x.from_code], codes[x.to_code], x.kind, x.rule) for x in web.propose(NODES, CFG)
        ]
        yield c, t, w, codes
        c.rollback()


def test_apply_proposes_each_link_once_under_one_run(world):
    c, t, w, _ = world
    run, n = web.apply(c, t, w, "tester@example.com")
    assert n == len(w.links) > 0
    rows = c.execute(
        "select status, run_id::text as run, made_by from objective_link where run_id = %s", (run,)
    ).fetchall()
    assert {(r["status"], r["run"], r["made_by"]) for r in rows} == {("proposed", run, web.MADE_BY)}
    assert c.execute("select flow from flow_run where id = %s", (run,)).fetchone()["flow"] == web.FLOW
    assert web.apply(c, t, w, "tester@example.com")[1] == 0, "a second run proposes nothing already standing"


def test_the_table_refuses_a_loop_a_maker_checking_itself_and_a_link_with_no_run(world):
    c, t, w, codes = world
    run, _ = web.apply(c, t, w, "tester@example.com")
    with pytest.raises(psycopg.errors.CheckViolation), c.transaction():
        c.execute(
            "insert into objective_link (tenant_id, from_code, to_code, kind, run_id, made_by) values (%s, %s, %s, 'needs', %s, 'x')",
            (t, codes["A"], codes["C"], run),
        )
    with pytest.raises(psycopg.errors.CheckViolation), c.transaction():
        c.execute(
            "update objective_link set status = 'checked', checked_by = made_by, checked_at = now() where run_id = %s",
            (run,),
        )
    with pytest.raises(psycopg.errors.NotNullViolation), c.transaction():
        c.execute(
            "insert into objective_link (tenant_id, from_code, to_code, kind, made_by) values (%s, %s, %s, 'helps', 'x')",
            (t, codes["A"], codes["E"]),
        )
    c.execute(
        "update objective_link set status = 'checked', checked_by = 'someone else', checked_at = now() where run_id = %s",
        (run,),
    )
