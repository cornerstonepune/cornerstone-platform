"""ADR 0129 decision 4: a subject's sheet is one seeded row; the topics are the subject's own rows; a made-up subject
gets a sheet from rows alone."""

import json
import os

import pytest

from engine.core import db
from engine.w1_bank import chain_sheet, chain_sources
from tests.rows import tenant

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def a_made_up_subject(conn, t, examples=()):
    """Subject ZZZ by rows only: the subject, two topics, a published list, and its sheet row."""
    conn.execute("insert into subject (tenant_id, code, name) values (%s, 'ZZZ', 'Made-up')", (t,))
    for i, code in enumerate(("ZZZ-B", "ZZZ-A")):
        conn.execute(
            "insert into topic (tenant_id, code, subject_code, name, ord) values (%s, %s, 'ZZZ', %s, %s)",
            (t, code, code, i),
        )
    chain_sources.load(conn, t, {
        "framework": {"code": "ZZZ-PUB", "name": "made-up list", "publisher": "nobody", "kind": "national"},
        "level": "G1",
        "rows": [
            {"subject": "ZZZ", "kind": "curricular_goal", "code": "ZG-1", "text": "A goal.", "ord": 1},
            {"subject": "ZZZ", "kind": "competency", "code": "ZC-1", "parent": "ZG-1", "text": "A competency.", "ord": 1},
            {"subject": "ZZZ", "kind": "learning_outcome", "code": "ZO-1", "parent": "ZC-1", "text": "An outcome.", "ord": 1},
        ],
    })  # fmt: skip
    value = {
        "exam": [{"framework": "ZZZ-PUB", "level": "{grade}", "area": "ZZZ"}],
        "rules": ["A made-up rule."],
        "examples": list(examples),
        "competencies": {"framework": "ZZZ-PUB", "goals": {"G1": ["ZG-1"]}},
    }
    conn.execute(
        "insert into config (tenant_id, key, value) values (%s, 'chain.sheet.ZZZ', %s)",
        (t, json.dumps(value)),
    )


def test_the_seeded_maths_sheet_names_its_exam_rules_competencies_and_the_subjects_own_topics(conn):
    t = tenant(conn)
    s = chain_sheet.sheet(conn, t, "NUM", "G1")
    topics = conn.execute(
        "select code, name from topic where tenant_id = %s and subject_code = 'NUM' order by ord", (t,)
    ).fetchall()
    assert s["topics"] == [dict(r) for r in topics]
    assert len([e for e in s["exam"] if e["framework"] == "NCERT-LO-2017"]) == 8  # NCERT 2017, Class 1 maths
    assert len(s["competencies"]) == 14  # NCF-SE 2023, CG-8, Foundational
    assert any("number range" in r for r in s["rules"])


def test_a_made_up_subject_gets_its_sheet_from_rows_alone(conn):
    t = tenant(conn)
    a_made_up_subject(conn, t, [{"line": "A line.", "objectives": ["The child does one thing."]}])
    s = chain_sheet.sheet(conn, t, "ZZZ", "G1")
    assert [x["code"] for x in s["topics"]] == ["ZZZ-B", "ZZZ-A"]
    assert [x["code"] for x in s["exam"]] == ["ZO-1"]
    assert [x["code"] for x in s["competencies"]] == ["ZC-1"]
    assert chain_sheet.shown(s) == {
        "rules": ["A made-up rule."],
        "examples": [{"line": "A line.", "objectives": ["The child does one thing."]}],
        "topics": ["ZZZ-B", "ZZZ-A"],
    }
