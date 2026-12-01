"""ADR 0134: a paper's subject is the same as before, and its questions are read once to find it, not once for every skill.

The old body is kept here, as a function of the test's own transaction, and the two are compared on every shape of
worksheet. Placeholder rows only, inside a rolled-back transaction: no school data.
"""

import re
from pathlib import Path

import pytest

from engine.core import db
from tests.rows import tenant

REPO = Path(__file__).resolve().parents[3]

OLD = """
create function pg_temp.old_sheet_subject(p_template uuid) returns text language sql stable as $$
  select min(tp.subject_code)
  from sheet_template t
  join skill s on s.tenant_id = t.tenant_id
    and (s.code = t.skill_set_code or s.code in (select i.skill_set_code from item i where i.id = any(t.item_ids)))
  join topic tp on tp.tenant_id = s.tenant_id and tp.code = s.topic_code
  where t.id = p_template
$$
"""


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def _template(conn, t, items, skill=None):
    return conn.execute(
        "insert into sheet_template (tenant_id, band, week, item_ids, source, skill_set_code)"
        " values (%s, 'G2', '2026-11-02', %s::uuid[], 'generated', %s) returning id",
        (t, items, skill),
    ).fetchone()["id"]


def _items(conn, n, skip=0):
    """`n` questions, one a skill as far as the skills go."""
    rows = conn.execute(
        "select id from (select id, skill_set_code, row_number() over (partition by skill_set_code order by id) as nth"
        " from item where skill_set_code is not null) i order by nth, skill_set_code limit %s offset %s",
        (n, skip),
    ).fetchall()
    return [r["id"] for r in rows]


def test_the_subject_of_a_paper_is_the_old_one_for_every_shape_of_worksheet(conn):
    t = tenant(conn)
    conn.execute(OLD)
    skills = {
        r["subject_code"]: r["code"]
        for r in conn.execute(
            "select tp.subject_code, min(s.code) as code from skill s join topic tp on tp.tenant_id = s.tenant_id"
            " and tp.code = s.topic_code where s.tenant_id = %s group by 1",
            (t,),
        ).fetchall()
    }
    one, two = sorted(skills)[:2]
    # the seed's questions are of one subject: some of them are put on each subject's skill, for this test alone
    asked = {one: _items(conn, 12), two: _items(conn, 12, skip=12)}
    for subject, items in asked.items():
        conn.execute("update item set skill_set_code = %s where id = any(%s)", (skills[subject], items))
    lost = conn.execute("select gen_random_uuid() as id").fetchone()["id"]
    unplaced = asked[one][0]  # a question on no skill set
    conn.execute("update item set skill_set_code = null where id = %s", (unplaced,))
    shapes = {
        "no skill, no question": _template(conn, t, []),
        "a skill only": _template(conn, t, [], skills[one]),
        "the other skill only": _template(conn, t, [], skills[two]),
        "questions only": _template(conn, t, asked[two]),
        "questions of two subjects": _template(conn, t, asked[one][1:4] + asked[two][:3]),
        "a skill, and questions of another subject": _template(conn, t, asked[one][1:4], skills[two]),
        "a question on no skill set": _template(conn, t, [unplaced]),
        "a question on no skill set, beside others": _template(conn, t, [unplaced, *asked[two][:2]]),
        "a question on no skill set, and a skill": _template(conn, t, [unplaced], skills[two]),
        "a question that is gone": _template(conn, t, [lost, asked[two][0]]),
    }
    got = {}
    for name, sid in shapes.items():
        r = conn.execute(
            "select sheet_subject(%s) as new, pg_temp.old_sheet_subject(%s) as old", (sid, sid)
        ).fetchone()
        assert r["new"] == r["old"], name
        got[name] = r["new"]
    assert got["no skill, no question"] is None and got["a question on no skill set"] is None
    assert got["questions only"] == two and got["questions of two subjects"] == min(one, two)
    # and a sample of the library's own worksheets
    rows = conn.execute(
        "select id, sheet_subject(id) as new, pg_temp.old_sheet_subject(id) as old from"
        " (select id from sheet_template order by md5(id::text) limit 60) t"
    ).fetchall()
    assert [r["id"] for r in rows if r["new"] != r["old"]] == []


def test_a_papers_questions_are_read_once_to_find_its_subject(conn):
    t = tenant(conn)
    paper = _template(conn, t, _items(conn, 24))
    # once before the pages are counted, so reading the function itself is not among them
    conn.execute("select sheet_subject(%s)", (paper,))
    plan = conn.execute(
        "explain (analyze, buffers, format json) select sheet_subject(%s)", (paper,)
    ).fetchone()["QUERY PLAN"][0]["Plan"]
    pages = plan["Shared Hit Blocks"] + plan["Shared Read Blocks"]
    # about 90 with statistics, 600 without; the old body 3,800 and more
    assert pages < 2000, f"{pages} pages to find one paper's subject"


def test_no_list_of_papers_reads_the_questions_again_for_every_skill():
    again = re.compile(r"s\.code\s+in\s*\(\s*select\s+i\.skill_set_code", re.I)
    files = [p for p in (REPO / "apps/web").rglob("*.ts*") if not {"node_modules", ".next"} & set(p.parts)]
    assert len(files) > 100
    assert [p.name for p in files if again.search(p.read_text(encoding="utf-8"))] == []
