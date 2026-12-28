"""A page's query is planned as what it reads.

Postgres guesses that a function returning a table returns 1,000 rows unless the function says otherwise.
`pii.read_child` returns one row, a child's name, and every page that lists children reads it once per child. The
Children page's query was guessed at 24,000 rows for 24 children, cost 653,786, so Postgres compiled it to machine
code (JIT) before running it: 2,057 ms of compiling for 25 ms of work on a laptop, and past the page's 8 s on CI's
runner, where `/growth` said "This page could not load" (main's browser job on 3d07f66, 2026-10-15). Migration
20261116090000 says the one row; these hold it.
"""

import re
import uuid

import pytest

from engine.core import db
from tests.rows import a_child_in


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


def _plan(conn, query):
    return conn.execute(f"explain (format json) {query}").fetchone()["QUERY PLAN"][0]["Plan"]


def test_a_function_that_returns_one_row_says_so(conn):
    rows = {
        r["sig"]: r["prorows"]
        for r in conn.execute(
            "select oid::regprocedure::text as sig, prorows from pg_proc"
            " where oid in ('pii.read_child(uuid,text)'::regprocedure, 'public.next_difficulty(uuid,text)'::regprocedure)"
        ).fetchall()
    }
    assert rows == {"pii.read_child(uuid,text)": 1, "next_difficulty(uuid,text)": 1}


def test_every_childs_name_is_planned_as_one_row_a_child_and_never_compiled(conn):
    """Listing the roll with each name is planned at the roll's own size, and cheaply enough that Postgres runs it
    rather than compiling it first."""
    roll = _plan(conn, "select c.id from child c where c.active")
    named = _plan(
        conn, "select p.first_name from child c, lateral pii.read_child(c.id, 'a plan') p where c.active"
    )
    assert named["Plan Rows"] == roll["Plan Rows"], "one name a child"
    jit_above = float(conn.execute("select current_setting('jit_above_cost') as v").fetchone()["v"])
    assert named["Total Cost"] < jit_above


def test_the_websites_role_never_compiles_a_query(conn):
    """A page's queries take milliseconds; compiling one to machine code first takes hundreds (JIT, worth it only for
    long reports). Postgres compiles whatever it guesses is costly, and a function that returns rows is guessed at 100
    or 1,000 of them — `jsonb_array_elements`, which a migration cannot correct as it corrected `pii.read_child`. A
    skill's page counted its mistakes in a query guessed at 8,730,000 rows for 3,530: 366 ms of compiling for 40 ms of
    work on a laptop, 4 s on CI's runner, and the page's heading missed its 5 s (PR #213's browser job on 3135c85).
    So the website's own role does not compile at all (migration 20261117090000)."""
    settings = conn.execute(
        "select coalesce(array_agg(x), '{}') as s from pg_db_role_setting d, unnest(d.setconfig) x"
        " where d.setrole = 'app_web'::regrole and d.setdatabase = 0"
    ).fetchone()["s"]
    assert "jit=off" in settings, settings


def _plan_analyzed(conn, query):
    return conn.execute(f"explain (analyze, format json) {query}").fetchone()["QUERY PLAN"][0]["Plan"]


def _rows_read(plan, relation):
    """Rows the plan took from `relation`, summed over every node that scans it."""
    own = plan["Actual Rows"] * plan["Actual Loops"] if plan.get("Relation Name") == relation else 0
    return own + sum(_rows_read(p, relation) for p in plan.get("Plans", []))


def test_a_classs_answers_are_read_from_its_own_children_not_from_every_answer_in_the_school(conn):
    """`answer_placed` groups the evidence by child. Asked for a class as `child_id in (select …)`, Postgres cannot
    reach below the grouping, so it grouped every answer in the school before keeping the class's: the skill page of a
    class of 40 took 1.1 s in CI (PR #353, run 41684713465) for a query that, asked as `child_id = any(array(select
    …))`, reads the class's rows only. These hold the shape the website's loaders use (`lib/queries-results.ts`)."""
    tenant = conn.execute("select id from tenant limit 1").fetchone()["id"]
    rung = conn.execute("select rung_code from skill where rung_code is not null limit 1").fetchone()[
        "rung_code"
    ]
    skill = conn.execute("select code from registry_skill limit 1").fetchone()["code"]
    for section, answers in (("PLAN-A", 3), ("PLAN-B", 600)):
        child = a_child_in(conn, section, "G2", "1", tenant)
        conn.execute(
            "insert into evidence_event (tenant_id, child_id, skill_code, rung_code, correct, channel, observed_at,"
            " confirmed_by) select %s, %s, %s, %s, true, 'item', now(), 'plan test' from generate_series(1, %s)",
            (tenant, child, skill, rung, answers),
        )
    conn.execute("analyze evidence_event")
    conn.execute(
        "set local enable_seqscan = off"
    )  # the question is what the query can reach, not what a tiny table costs
    asked = (
        "select a.child_id from answer_placed a where a.confirmed_by is not null and a.child_id"
        " {} (select id from child_now where active and section = 'PLAN-A'{})"
    )
    narrowed = _plan_analyzed(conn, asked.format("= any(array", ")"))
    assert _rows_read(narrowed, "evidence_event") <= 3, "only the class's own three answers are read"
    widened = _plan_analyzed(conn, asked.format("in", ""))
    assert _rows_read(widened, "evidence_event") >= 603, (
        "the old shape reads them all (this is what the test guards)"
    )


def test_the_websites_class_loaders_ask_for_answers_by_equality():
    from pathlib import Path

    source = (Path(__file__).resolve().parents[3] / "apps/web/lib/queries-results.ts").read_text()
    assert "answers(sql`a.child_id in (" not in source, (
        "a.child_id = any(array(select …)) reaches below the view's grouping"
    )


def test_a_classs_children_are_found_from_the_class_not_by_reading_every_childs_enrolments(conn):
    """`child_now` gives each child the class of their open enrolment. Written as one "latest enrolment" lateral per
    child, asking for a class's children read the enrolments of every child in the school, once per class asked:
    `class_band`, which a page asks for each class, made the topics query 19 s against 2.4 s from `child` at 43 classes
    (PR #561's browser shards, 10 Nov 2026). The open enrolments are read from the class's own (`enrolment_class_idx`)."""
    tenant = conn.execute("select id from tenant limit 1").fetchone()["id"]
    for k in range(40):
        for roll in range(1, 11):
            a_child_in(conn, f"PLAN-{k}", "G2", str(roll), tenant)
    conn.execute("analyze child")
    conn.execute("analyze enrolment")
    conn.execute("analyze school_class")
    plan = _plan_analyzed(conn, "select id from child_now where active and section = 'PLAN-7'")
    assert plan["Actual Rows"] == 10
    open_read = _rows_read(plan, "enrolment") - _rows_read(_plan_analyzed(conn, "select 1"), "enrolment")
    assert open_read <= 10 + 1, "only the class's own enrolments are read, never one per child in the school"


def test_a_guarded_table_is_planned_at_its_own_size_not_at_one_row(conn):
    """The website's own rule is on every row of a guarded table. Written so the planner cannot use it (ADR 0149) it
    estimated one row per table whatever it held, and a page's joins became nested loops that re-read the whole roll
    once per row: the paper list 2.4 s, My day's counts 3.5 s on CI's own data."""
    tenant = conn.execute("select id from tenant limit 1").fetchone()["id"]
    child = a_child_in(conn, "PLAN-R", "G2", "1", tenant)
    rung = conn.execute("select rung_code from skill where rung_code is not null limit 1").fetchone()[
        "rung_code"
    ]
    skill = conn.execute("select code from registry_skill limit 1").fetchone()["code"]
    conn.execute(
        "insert into evidence_event (tenant_id, child_id, skill_code, rung_code, correct, channel, observed_at,"
        " confirmed_by) select %s, %s, %s, %s, true, 'item', now(), 'plan test' from generate_series(1, 500)",
        (tenant, child, skill, rung),
    )
    conn.execute("analyze evidence_event")
    rows = conn.execute("select count(*)::int as n from evidence_event").fetchone()["n"]
    conn.execute("set local role app_web")
    try:
        guess = _plan(conn, "select id from evidence_event")["Plan Rows"]
    finally:
        conn.execute("reset role")
    assert guess >= rows / 10, (
        f"the planner expects {guess} of {rows} rows: the website's rule has collapsed the estimate again (ADR 0149)"
    )


def _rereads(plan, in_subplan=False):
    """Where a plan reads an intermediate result (a CTE) again for each row of something else: inside a correlated
    sub-plan, or as the inner side of a nested loop. Each is work that grows with the square of the rows."""
    found = []
    if plan["Node Type"] == "CTE Scan" and in_subplan:
        found.append(f"a sub-plan reads {plan['CTE Name']} per row")
    kids = plan.get("Plans", [])
    if plan["Node Type"] == "Nested Loop" and len(kids) == 2:
        inner = kids[1]
        while inner["Node Type"] in ("Materialize", "Hash") and inner.get("Plans"):
            inner = inner["Plans"][0]
        if inner["Node Type"] == "CTE Scan":
            found.append(f"a nested loop reads {inner['CTE Name']} per row")
    for k in kids:
        found += _rereads(k, in_subplan or k.get("Parent Relationship") == "SubPlan")
    return found


def test_a_levels_window_reads_each_answer_once(conn):
    """The levels page and Today's count read every child's level window on each load (ADR 0156). Its old body asked
    for the latest share, the repeating misconception and the recheck with sub-selects over every answer, once per
    level: 3,600 answers took 5 s. Planned as the page asks for it (no child), nothing may be read again per row."""
    body = conn.execute(
        "select prosrc from pg_proc where oid = 'public.graph_level_window(uuid, boolean)'::regprocedure"
    ).fetchone()
    windows = {
        objectives: re.sub(
            r"\bp_objectives\b", objectives, re.sub(r"\bp_child\b", "null::uuid", body["prosrc"])
        )
        for objectives in ("false", "true")
    }  # skills and sets (the page), and objectives (a child's map, ADR 0197)
    # The view of left-out answers (ADR 0302) keeps two lists of its own. `papers` is read once for each question an
    # educator left out, never for each answer. `left_out` is read by a loop only where Postgres expects a single
    # answer, as on these empty tables. With a school's answers in, it may not be.
    papers, left_out = (f"a nested loop reads {name} per row" for name in ("papers", "left_out"))
    for objectives, sql in windows.items():
        assert set(_rereads(_plan(conn, sql))) <= {papers, left_out}, objectives
    _a_schools_answers(conn)
    for objectives, sql in windows.items():
        assert set(_rereads(_plan(conn, sql))) <= {papers}, f"{objectives}, with a school's answers"


def _a_schools_answers(conn):
    """2,000 marked answers of one child and the evidence each gave, counted by Postgres, all rolled back."""
    tenant = conn.execute("select id from tenant limit 1").fetchone()["id"]
    rung = conn.execute("select rung_code from skill where rung_code is not null limit 1").fetchone()[
        "rung_code"
    ]
    skill = conn.execute("select code from registry_skill limit 1").fetchone()["code"]
    child = a_child_in(conn, "PLAN-W", "G2", "1", tenant)
    tag = uuid.uuid4().hex.upper()
    item = conn.execute(
        "insert into item (tenant_id, item_key, template, rung_code, skill_codes, signal, fmt, spec, responses)"
        " values (%s, %s, 'rows', %s, array[%s], 'Procedural', 'column', '{}', '[]') returning id",
        (tenant, f"plan/{tag}", rung, skill),
    ).fetchone()["id"]
    template = conn.execute(
        "insert into sheet_template (tenant_id, band, source, code, item_ids) values (%s, 'G2', 'library', %s, %s)"
        " returning id",
        (tenant, f"PL-{tag[:8]}", [item]),
    ).fetchone()["id"]
    paper = conn.execute(
        "insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, print_status, week, section, kind)"
        " values (%s, %s, %s, %s, 'returned', '2090-01-02', 'PLAN-W', 'practice') returning id",
        (tenant, "CS" + tag, template, child),
    ).fetchone()["id"]
    capture = conn.execute(
        "insert into capture (tenant_id, path, pages, sheet_instance_id, status) values (%s, 'p.pdf', 1, %s,"
        " 'processed') returning id",
        (tenant, paper),
    ).fetchone()["id"]
    conn.execute(
        "with r as (insert into item_result (tenant_id, capture_id, item_id, rid, raw_read, status, state)"
        " select %s, %s, %s, 'a' || n, '{}', 'correct', 'confirmed' from generate_series(1, 2000) n returning id)"
        " insert into evidence_event (tenant_id, child_id, skill_code, rung_code, correct, channel, item_result_id,"
        " observed_at, confirmed_by) select %s, %s, %s, %s, true, 'item', id, now(), 'plan test' from r",
        (tenant, capture, item, tenant, child, skill, rung),
    )
    for table in ("item_result", "evidence_event", "capture", "sheet_instance"):
        conn.execute(f"analyze {table}")


def _node(plan, key, value):
    if plan.get(key) == value:
        return plan
    for k in plan.get("Plans", []):
        if (hit := _node(k, key, value)) is not None:
            return hit
    return None


def test_a_levels_window_plans_the_school_at_its_size(conn):
    """A SQL function's statement is planned once with its argument unknown, so the test above, which writes null in,
    planned a query that never runs. As run, `p_child is null or g.child_id = p_child` was guessed at 3 answers of the
    school's 724, the answers met their marks by nested loops, and the levels page passed its 8 s on CI (u66, nightly
    9 Dec 2026). Planned as the function plans it, the school's answers are guessed at the school's size (migration
    20270318090000)."""
    body = conn.execute(
        "select prosrc from pg_proc where oid = 'public.graph_level_window(uuid, boolean)'::regprocedure"
    ).fetchone()["prosrc"]
    conn.execute("set local plan_cache_mode = force_generic_plan")
    # the window's one body (migration 20270320090000), as `graph_level_window(uuid)` runs it: no objectives
    sql = re.sub(r"\bp_objectives\b", "$2", re.sub(r"\bp_child\b", "$1", body))
    conn.execute("prepare level_window(uuid, boolean) as " + sql)
    try:
        plan = conn.execute("explain (format json) execute level_window(null, false)").fetchone()[
            "QUERY PLAN"
        ][0]["Plan"]
    finally:
        conn.execute("deallocate level_window")
    answers = _node(plan, "Subplan Name", "CTE ans")
    assert answers is not None, "the answers are read once, as `ans`"
    school = _plan(conn, "select * from graph_answer")["Plan Rows"]
    assert answers["Plan Rows"] >= school, (
        f"guessed at {answers['Plan Rows']} of the school's {school} answers"
    )


def test_the_levels_page_window_never_reads_the_objective_links(conn):
    """The window's one body also carries a child's objectives (ADR 0197), behind a switch. As the levels page runs it
    (a generic plan, no child, no objectives) the links must not be read at all: a lookup joined to every answer ran
    once per answer and made the page four times slower (review of migration 20270320090000)."""
    body = conn.execute(
        "select prosrc from pg_proc where oid = 'public.graph_level_window(uuid, boolean)'::regprocedure"
    ).fetchone()["prosrc"]
    conn.execute("set local plan_cache_mode = force_generic_plan")
    sql = re.sub(r"\bp_objectives\b", "$2", re.sub(r"\bp_child\b", "$1", body))
    from tests.test_calibration import LEVEL, SECURE, _a_child_at, _a_skill

    skill = _a_skill(conn)
    t = conn.execute("select tenant_id from skill where code = %s limit 1", (skill["code"],)).fetchone()[
        "tenant_id"
    ]
    _a_child_at(conn, "PLAN-OBJ", skill, LEVEL, SECURE)  # answers to read, rolled back with the test
    lo = conn.execute("select code from learning_objective where tenant_id = %s limit 1", (t,)).fetchone()[
        "code"
    ]
    camp = conn.execute("select id from campus where tenant_id = %s limit 1", (t,)).fetchone()["id"]
    signer = conn.execute(
        "insert into staff (tenant_id, campus_id) values (%s, %s) returning id", (t, camp)
    ).fetchone()
    conn.execute(
        "insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by, checked_by,"
        " signed_by, signed_at) values (%s, %s, 'cal', %s, 'live', 'linker', 'checker', %s, now())"
        " on conflict do nothing",
        (t, skill["code"], lo, signer["id"]),
    )
    conn.execute("prepare level_window_off(uuid, boolean) as " + sql)

    def read(p):
        here = [p] if p.get("Relation Name") == "question_objective" and p.get("Actual Loops", 0) > 0 else []
        return here + [n for k in p.get("Plans", []) for n in read(k)]

    try:
        plans = {
            on: conn.execute(
                f"explain (analyze, format json) execute level_window_off(null, {on})"
            ).fetchone()["QUERY PLAN"][0]["Plan"]
            for on in ("false", "true")
        }
    finally:
        conn.execute("deallocate level_window_off")
    assert read(plans["true"]), (
        "a child's map reads the links"
    )  # so the levels page's plan had answers to read them for
    assert read(plans["false"]) == [], "the levels page reads the objective links"
