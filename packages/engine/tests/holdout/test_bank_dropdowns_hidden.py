"""Hidden tests for the edit screen's dropdowns read as exists: ties in a topic's place or a skill's ladder order keep the
old order (by code), a topic whose skills have no drawable question is not offered, and every topic's skills are found
without reading the whole question bank. Against the real schema, rolled back."""

from engine.w2_print import edit_paper
from tests import test_edit_paper
from tests.test_bank_dropdowns_read_little import (
    OLD_SKILLS,
    OLD_TOPICS,
    Recorded,
    assert_same_as_before,
    item_rows_read,
)

conn = test_edit_paper.conn  # the real schema, rolled back
paper = test_edit_paper.paper  # a home assessment of one child


def test_ties_in_place_and_ladder_order_keep_the_old_order(conn, paper):
    first, second = [r["code"] for r in conn.execute(OLD_TOPICS).fetchall()[:2]]
    conn.execute(
        "update topic set ord = (select ord from topic where code = %s) where code = %s", (first, second)
    )
    busiest = conn.execute(
        "select s.topic_code from skill s where exists (select 1 from drawable_item d where d.tenant_id = s.tenant_id"
        " and d.skill_set_code = s.code) group by 1 order by count(*) desc, 1 limit 1"
    ).fetchone()["topic_code"]
    codes = [r["code"] for r in conn.execute(OLD_SKILLS, (busiest,))]
    assert len(codes) > 2
    conn.execute(
        "update skill set ladder_order = 1 where topic_code = %s and code = any(%s)", (busiest, codes[1:])
    )
    conn.execute("update skill set ladder_order = null where code = %s", (codes[0],))
    assert_same_as_before(conn, paper)


def test_a_topic_whose_skills_have_no_drawable_question_is_not_offered(conn, paper):
    topic = conn.execute(OLD_TOPICS).fetchall()[-1]["code"]
    conn.execute(
        "update skill_level set confirmed_at = null, confirmed_by = null where skill_code in"
        " (select code from skill where topic_code = %s)",
        (topic,),
    )
    offered = assert_same_as_before(conn, paper)
    assert topic not in offered
    assert not edit_paper.bank(conn, paper, topic)["skills"]


def test_no_topic_reads_the_whole_bank_to_list_its_skills(conn, paper):
    drawable = conn.execute("select count(*) as n from drawable_item").fetchone()["n"]
    for t in conn.execute(OLD_TOPICS).fetchall():
        seen = Recorded(conn)
        edit_paper.bank(seen, paper, t["code"])
        read = item_rows_read(conn, seen.sent)
        assert read < drawable / 10, f"{t['code']}: read {read} of {drawable} drawable questions"
