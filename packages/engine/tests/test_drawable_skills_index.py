"""ADR 0136: the skills a paper may be drawn from are the same as before, and the question bank's table is not read.

Planning an assessment read every active question of the bank to learn which registry skills each skill's questions
use: on live 72,719 pages, 10.4 s once, where the page gives up at 8 s. The old list is kept here and compared with
the new one as the bank stands and with a level, a kind and a question each taken out. Nothing is kept.
"""

import pytest

from engine.core import db
from engine.w2_print import shelf

OLD = """
    select s.code, s.rung_code, s.ladder_order,
           case when exists (select 1 from drawable_item i where i.skill_set_code = s.code)
                then s.registry_codes[1] end as own,
           (select coalesce(array_agg(distinct x), '{}') from drawable_item i, unnest(i.skill_codes) x
             where i.skill_set_code = s.code) as skills
    from skill s"""


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def _same(conn):
    old = {
        r["code"]: (r["rung_code"], r["ladder_order"], r["own"], set(r["skills"]))
        for r in conn.execute(OLD).fetchall()
    }
    new = {
        c["code"]: (c["rung"], c["order"], c["own"], c["skills"])
        for c in shelf._catalog(conn, None, every=True)
    }
    assert new == old
    return new


def _a_place(conn):
    """A skill and level with a question a paper may draw, and one such question."""
    return conn.execute(
        "select d.* from drawable_item d order by d.skill_set_code, d.difficulty, d.item_key limit 1"
    ).fetchone()


def test_the_skills_of_every_skill_set_are_the_old_ones(conn):
    now = _same(conn)
    assert any(skills for _, _, _, skills in now.values())


def test_a_skill_only_one_question_uses_is_seen_and_goes_with_that_question(conn):
    q = _a_place(conn)
    conn.execute(
        "update item set skill_codes = array['TEST.ONLY', 'TEST.ONLY'] || skill_codes where id = %s",
        (q["id"],),
    )
    assert "TEST.ONLY" in _same(conn)[q["skill_set_code"]][3]
    conn.execute("update item set status = 'retired' where id = %s", (q["id"],))
    assert "TEST.ONLY" not in _same(conn)[q["skill_set_code"]][3]


def test_a_level_no_one_has_confirmed_gives_none_of_its_skills(conn):
    q = _a_place(conn)
    conn.execute("update item set skill_codes = array['TEST.ONLY'] where id = %s", (q["id"],))
    conn.execute(
        "update skill_level set confirmed_at = null, confirmed_by = null where tenant_id = %s and skill_code = %s and difficulty = %s",
        (q["tenant_id"], q["skill_set_code"], q["difficulty"]),
    )
    assert "TEST.ONLY" not in _same(conn)[q["skill_set_code"]][3]


def test_a_stopped_kind_is_out_at_its_level(conn):
    q = _a_place(conn)
    conn.execute(
        "update item set skill_codes = array['TEST.ONLY'] where skill_set_code = %s and difficulty = %s and fmt = %s and template = %s",
        (q["skill_set_code"], q["difficulty"], q["fmt"], q["template"]),
    )
    assert "TEST.ONLY" in _same(conn)[q["skill_set_code"]][3]
    conn.execute(
        "update skill_level_question_type set stopped_at = now(), stopped_by = 'placeholder@school.test'"
        " where tenant_id = %s and skill_code = %s and difficulty = %s and question_type = %s",
        (q["tenant_id"], q["skill_set_code"], q["difficulty"], q["question_type"]),
    )
    assert "TEST.ONLY" not in _same(conn)[q["skill_set_code"]][3]


def _copy(conn, q, **changed):
    """A question as `q`, but for `changed`, with a skill no other question uses."""
    row = {k: q[k] for k in ("skill_set_code", "difficulty", "fmt", "template")} | changed
    conn.execute(
        "insert into item (tenant_id, item_key, template, rung_code, skill_codes, signal, fmt, stem, spec, responses,"
        " tags, source, status, skill_set_code, difficulty, eval_type)"
        " select tenant_id, 'TEST.TWIN', %(template)s, rung_code, array['TEST.ONLY'], signal, %(fmt)s, stem, spec,"
        " responses, tags, source, status, %(skill_set_code)s, %(difficulty)s, eval_type from item where id = %(id)s",
        row | {"id": q["id"]},
    )
    return row


def _stop(conn, q, row, kind):
    done = conn.execute(
        "update skill_level_question_type set stopped_at = now(), stopped_by = 'placeholder@school.test'"
        " where tenant_id = %s and skill_code = %s and difficulty = %s and question_type = %s",
        (q["tenant_id"], row["skill_set_code"], row["difficulty"], kind),
    )
    assert done.rowcount == 1


def test_a_twin_at_a_level_that_may_not_be_drawn_is_not_vouched_for_by_one_that_may(conn):
    q = _a_place(conn)
    other = conn.execute(
        "select difficulty from skill_level where skill_code = %s and difficulty <> %s limit 1",
        (q["skill_set_code"], q["difficulty"]),
    ).fetchone()["difficulty"]
    conn.execute(
        "update skill_level set confirmed_at = null, confirmed_by = null where skill_code = %s and difficulty = %s",
        (q["skill_set_code"], other),
    )
    _copy(conn, q, difficulty=other)
    assert "TEST.ONLY" not in _same(conn)[q["skill_set_code"]][3]


def test_a_twin_of_another_format_stopped_here_is_not_vouched_for(conn):
    q = conn.execute(
        "select * from drawable_item where question_type = fmt order by item_key limit 1"
    ).fetchone()
    kind = conn.execute(
        "select code from question_type where code <> %s order by code limit 1", (q["fmt"],)
    ).fetchone()["code"]
    row = _copy(conn, q, fmt=kind)
    _stop(conn, q, row, kind)
    assert "TEST.ONLY" not in _same(conn)[q["skill_set_code"]][3]


def test_a_twin_of_another_template_whose_kind_no_one_approved_is_not_vouched_for(conn):
    q = conn.execute(
        "select * from drawable_item where question_type = template and template <> fmt order by item_key limit 1"
    ).fetchone()
    _copy(conn, q, template="TEST.TEMPLATE")
    assert "TEST.ONLY" not in _same(conn)[q["skill_set_code"]][3]


def _scans_of_item(plan):
    own = [(plan["Node Type"], plan.get("Index Name"))] if plan.get("Relation Name") == "item" else []
    return own + [s for p in plan.get("Plans", []) for s in _scans_of_item(p)]


def _asked(conn):
    """The list's own query, as `_catalog` sends it."""
    sent = []

    class Spy:
        def execute(self, q, p):
            sent.append((q, p))
            return conn.execute(q, p)

    shelf._catalog(Spy(), None, every=True)
    return sent[0]


def test_the_list_is_answered_from_the_index_never_from_the_bank_itself(conn):
    q, p = _asked(conn)
    plan = conn.execute("explain (format json) " + q, p).fetchone()["QUERY PLAN"][0]["Plan"]
    scans = set(_scans_of_item(plan))
    assert scans == {("Index Only Scan", "item_drawable_skills_idx")}, scans


def test_the_list_reads_less_than_half_of_what_the_old_one_does(conn):
    """Pages, not seconds, both with the index: alone, it leaves the old list asking of every question."""

    def pages(q, p=None):
        plan = conn.execute("explain (analyze, buffers, format json) " + q, p).fetchone()["QUERY PLAN"][0]
        return plan["Plan"]["Shared Hit Blocks"] + plan["Plan"]["Shared Read Blocks"]

    conn.execute("set local jit = off")
    new, old = pages(*_asked(conn)), pages(OLD)
    assert new * 2 < old, (new, old)
