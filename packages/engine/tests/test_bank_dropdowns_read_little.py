"""The edit screen's topic and skill dropdowns (`edit_paper.bank`) give the rows they always gave, in the same order,
without reading every drawable question to find a handful of topics. Live, the topics query read 18,926 pages a call
for 6 rows and ran up to 67 s, so the screen said "This page could not load". Against the real schema, rolled back."""

from engine.w2_print import edit_paper
from tests import test_edit_paper

conn = test_edit_paper.conn  # the real schema, rolled back
paper = test_edit_paper.paper  # a home assessment of one child

# The two queries as they stood before the rewrite: the rows they return are the rows the rewrite must return.
OLD_TOPICS = (
    "select distinct t.code, t.name, t.ord from drawable_item d join skill s on s.tenant_id = d.tenant_id"
    " and s.code = d.skill_set_code join topic t on t.tenant_id = s.tenant_id and t.code = s.topic_code"
    " order by t.ord, t.code"
)
OLD_SKILLS = (
    "select distinct s.code, s.name, s.ladder_order from drawable_item d join skill s on s.tenant_id ="
    " d.tenant_id and s.code = d.skill_set_code where s.topic_code = %s order by s.ladder_order, s.code"
)
BY = "bank-test@school.test"


class Recorded:
    """The connection, with every statement sent through it kept, so a test can ask Postgres how each one ran."""

    def __init__(self, c):
        self._c, self.sent = c, []

    def execute(self, query, params=None):
        self.sent.append((query, params))
        return self._c.execute(query, params)

    def __getattr__(self, name):
        return getattr(self._c, name)


def item_rows_read(conn, sent) -> int:
    """How many rows of the question bank (`item`) every statement sent took off the table, from the plan it ran."""

    def walk(n):
        own = n.get("Actual Rows", 0) * n.get("Actual Loops", 1) if n.get("Relation Name") == "item" else 0
        return own + sum(walk(c) for c in n.get("Plans", []))

    total = 0
    for query, params in sent:
        assert str(query).lstrip().lower().startswith(("select", "with")), f"bank only reads: {query}"
        plan = conn.execute(f"explain (analyze, format json) {query}", params).fetchone()
        total += walk(next(iter(plan.values()))[0]["Plan"])
    return total


def assert_same_as_before(conn, qr):
    topics = edit_paper.bank(conn, qr)["topics"]
    assert [dict(r) for r in topics] == [dict(r) for r in conn.execute(OLD_TOPICS)], "same topics, same order"
    for t in conn.execute("select code from topic order by code").fetchall():
        skills = edit_paper.bank(conn, qr, t["code"])["skills"]
        old = conn.execute(OLD_SKILLS, (t["code"],)).fetchall()
        assert [dict(r) for r in skills] == [dict(r) for r in old], f"same skills of {t['code']}, same order"
    return {t["code"] for t in topics}


def awkward(conn) -> None:
    """Rows that take a skill off the dropdowns, each the only drawable skill of its topic where one is: every level of
    one skill unconfirmed, every kind of another withdrawn, every kind of a third stopped; and a topic with no skill."""
    tenant = conn.execute("select id from tenant limit 1").fetchone()["id"]
    one, withdrawn, stopped = [
        r["code"]
        for r in conn.execute(
            "select s.code from skill s where exists (select 1 from drawable_item d where d.tenant_id = s.tenant_id"
            " and d.skill_set_code = s.code) order by (select count(*) from skill o where o.tenant_id = s.tenant_id"
            " and o.topic_code = s.topic_code), s.code limit 3"
        )
    ]
    conn.execute(
        "update skill_level set confirmed_at = null, confirmed_by = null where skill_code = %s", (one,)
    )
    conn.execute(
        "insert into approval (tenant_id, kind, target, decision, by) select distinct %s::uuid, 'question_type',"
        " question_type, 'withdrawn', %s from drawable_item where skill_set_code = %s",
        (tenant, BY, withdrawn),
    )
    conn.execute(
        "update skill_level_question_type set stopped_at = now(), stopped_by = %s where skill_code = %s",
        (BY, stopped),
    )
    conn.execute(
        "insert into topic (tenant_id, code, subject_code, name, ord) select tenant_id, 'BANKTEST.EMPTY',"
        " subject_code, 'A topic with no skill', -1 from topic order by ord limit 1"
    )


def test_the_topic_and_skill_dropdowns_give_the_same_rows_in_the_same_order_as_before(conn, paper):
    before = assert_same_as_before(conn, paper)
    awkward(conn)
    after = assert_same_as_before(conn, paper)
    assert after < before, "the awkward rows took at least one topic off the dropdown"
    assert "BANKTEST.EMPTY" not in after, "a topic with no skill is never offered"


def test_opening_the_dropdowns_reads_a_few_questions_not_the_whole_bank(conn, paper):
    drawable = conn.execute("select count(*) as n from drawable_item").fetchone()["n"]
    busiest = conn.execute(
        "select s.topic_code from drawable_item d join skill s on s.tenant_id = d.tenant_id and s.code ="
        " d.skill_set_code group by 1 order by count(*) desc, 1 limit 1"
    ).fetchone()["topic_code"]
    seen = Recorded(conn)
    edit_paper.bank(seen, paper, busiest)
    read = item_rows_read(conn, seen.sent)
    # One question is enough to know a topic or a skill is offered. Before the rewrite, every drawable question was read.
    assert read < drawable / 10, f"opening the dropdowns read {read} of {drawable} drawable questions"
