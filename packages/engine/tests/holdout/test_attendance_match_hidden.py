"""ADR 0190 item 3a (hidden): the report's names are matched inside pii by `pii.match_report_names`; no name in the
answer, each child matched logged, the engine's role reads no name table. Made-up names, a rolled-back transaction."""

import json
import os
import uuid

import pytest

from engine.core import db
from tests.voice_rows import a_k2_class

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def world():
    with db.connect() as c:
        k = a_k2_class(c)
        kids = [r["child_id"] for r in c.execute(
            "select e.child_id from enrolment e where e.class_id = %s order by e.roll_no limit 3", (k["class"],))]  # fmt: skip
        tag = uuid.uuid4().hex[:6]
        c.execute(
            "update pii.child set first_name = %s, last_name = 'Testchild' where child_id = %s",
            (f"Zed{tag}", kids[0]),
        )
        c.execute(
            "update pii.child set first_name = %s, last_name = '' where child_id = %s",
            (f"Yan{tag}", kids[1]),
        )
        t = c.execute("select tenant_id from child where id = %s", (kids[0],)).fetchone()["tenant_id"]
        yield c, t, kids, tag
        c.rollback()


def _match(c, t, names):
    q = json.dumps([{"n": i, "name": nm, "grade": g} for i, (nm, g) in enumerate(names, 1)])
    return [
        dict(r)
        for r in c.execute("select * from pii.match_report_names(%s, %s::jsonb, 'Bina Basil')", (t, q))
    ]


def test_full_name_ignores_case_spaces_and_punctuation(world):
    c, t, kids, tag = world
    got = _match(c, t, [(f"  zed{tag}   TESTCHILD.", None)])
    assert got == [{"n": 1, "child_id": kids[0], "by_grade": False}]


def test_a_first_name_only_child_is_matched_in_the_programs_grade_only(world):
    c, t, kids, tag = world
    assert _match(c, t, [(f"Yan{tag} Surname", "K2")]) == [{"n": 1, "child_id": kids[1], "by_grade": True}]
    assert _match(c, t, [(f"Yan{tag} Surname", "G3")]) == []
    assert _match(c, t, [(f"Yan{tag} Surname", None)]) == []


def test_two_children_of_one_name_are_both_answered_never_picked(world):
    c, t, kids, tag = world
    c.execute(
        "update pii.child set first_name = %s, last_name = 'Testchild' where child_id = %s",
        (f"Zed{tag}", kids[2]),
    )
    got = _match(c, t, [(f"Zed{tag} Testchild", None)])
    assert sorted(r["child_id"] for r in got) == sorted([kids[0], kids[2]])


def test_the_answer_holds_no_name_and_each_child_matched_is_logged(world):
    c, t, kids, tag = world
    got = _match(c, t, [(f"Zed{tag} Testchild", None), ("Nobody Atall", None)])
    assert tag not in json.dumps(got, default=str)
    logged = c.execute(
        "select count(*) as n from access_log where child_id = %s and action = 'attendance_match' and actor = 'Bina Basil'",
        (kids[0],),
    ).fetchone()["n"]
    assert logged == 1


def test_the_engines_role_may_call_the_door_but_not_read_names(world):
    c, t, kids, tag = world
    if not c.execute("select 1 from pg_roles where rolname = 'app_engine'").fetchone():
        pytest.skip("no app_engine role here")
    row = c.execute(
        "select has_table_privilege('app_engine', 'pii.child', 'select') as reads,"
        " has_function_privilege('app_engine', 'pii.match_report_names(uuid, jsonb, text)', 'execute') as calls"
    ).fetchone()
    assert row["reads"] is False and row["calls"] is True


def test_no_actor_no_match(world):
    c, t, kids, tag = world
    with pytest.raises(Exception, match="person"):
        c.execute("select * from pii.match_report_names(%s, '[]'::jsonb, ' ')", (t,))
