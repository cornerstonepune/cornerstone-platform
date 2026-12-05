"""ADR 0125, gate 0 of the Grades 1-4 map: the database refuses a bad row on a rebuilt topic, and only there.

A topic is switched on by a seeded row (config `rebuild.topics`, empty as shipped) and only for a band in
`rebuild.bands` (Grades 1-4). Each forbidden write is tried on a switched-on topic and refused, then the same write is
made on a topic that is not switched on, and on K2 even when the list names K2, and succeeds. An objective taught in a
switched-on grade through its also_bands is guarded too (ADR 0127). Retiring a skill never loses or orphans a child's
evidence. `one_table` has one row per live academic objective taught in Grades 1-4, its single values as columns (ADR
0128). Each test rolls back.
"""

import json
import os
import uuid

import psycopg
import pytest

from engine.core import db
from tests.rows import a_child, a_member_of_staff, tenant

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

ON, OFF = "GATE0-ON", "GATE0-OFF"
G1_G4 = ["G1", "G2", "G3", "G4"]


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


@pytest.fixture
def world(conn):
    """Two topics of maths, ON switched on for Grade 3 and, to prove the list cannot reach kindergarten, for K2."""
    t = tenant(conn)
    for i, code in enumerate((ON, OFF)):
        conn.execute(
            "insert into topic (tenant_id, code, subject_code, name, ord) values (%s, %s, 'NUM', %s, %s)",
            (t, code, code, 900 + i),
        )
    conn.execute(
        "update config set value = %s where tenant_id = %s and key = 'rebuild.topics'",
        (json.dumps([{"band": "G3", "topic": ON}, {"band": "K2", "topic": ON}]), t),
    )
    for code in ("GATE0.SKILL.A", "GATE0.SKILL.B", "GATE0.SKILL.C"):
        conn.execute(
            "insert into registry_skill (tenant_id, code, domain, strand, name) values (%s, %s, 'NUM', 'gate0', %s)",
            (t, code, code),
        )
    return t


def _row(code, topic=ON, band="G3", **change):
    """An objective as its checker saw it, whole: what a proposal carries in proposal->'row' (ADR 0125)."""
    return {"code": code, "title": "The child adds two numbers.", "subject_code": "NUM", "topic_code": topic, "band": band,
            "also_bands": [], "kind": "academic", "source_text": None, "no_source": False, **change}  # fmt: skip


def _passed(conn, t, code, status="auto_passed", kind="objective", body=None, subject="NUM", maker="learning-objective v1",
            checker="learning-objective check v1", door="app_engine"):  # fmt: skip
    """A proposal a maker (a station version) made and a different checker passed, naming the row it is about and
    written through the engine's own login role, as the engine writes one: the row's maker and checker. An objective's
    proposal carries the row its checker saw (on ON, in G3 unless the body says otherwise)."""
    was = conn.execute("select session_user u").fetchone()["u"]
    conn.execute(f"set local session authorization {door}")
    made = conn.execute(
        "insert into curriculum_proposal (tenant_id, run_id, kind, subject_code, proposal, proposer, validator, status,"
        " machine) values (%s, gen_random_uuid(), %s, %s, %s, %s, %s, %s, 'gate0 test') returning id",
        (
            t,
            kind,
            subject,
            json.dumps(body or {"objective_code": code, "row": _row(code)}),
            maker,
            checker,
            status,
        ),
    ).fetchone()["id"]
    conn.execute(f"set local session authorization {was}")
    return made


OBJECTIVE = (
    "insert into learning_objective (tenant_id, code, band, subject, unit, title, signal, subject_code, topic_code,"
    " proposal_id) values (%s, %s, %s, 'Maths', 'gate0', 'The child adds two numbers.', 'adds', 'NUM', %s, %s)"
)


def _objective(conn, t, topic, band="G3", vouched=False):
    code = f"GATE0-{uuid.uuid4().hex[:8]}"
    seen = {"objective_code": code, "row": _row(code, topic, band)}
    conn.execute(OBJECTIVE, (t, code, band, topic, _passed(conn, t, code, body=seen) if vouched else None))
    return code


LINE = (
    "insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, reason)"
    " values (%s, %s, %s, %s, %s, %s)"
)


def _statement(conn, t, kind, nth=0):
    """A framework line of this kind: competency (NCF), curricular_goal (NCF, for a 'none' row), learning_outcome (NCERT)."""
    return conn.execute(
        "select framework_code f, code s from framework_statement where tenant_id = %s and kind = %s"
        " order by framework_code, code offset %s limit 1",
        (t, kind, nth),
    ).fetchone()


def _refused(conn, sql, args, word):
    conn.execute("savepoint try")
    with pytest.raises(psycopg.errors.RaiseException, match=word):
        conn.execute(sql, args)
    conn.execute("rollback to savepoint try")


NOW = "set constraints learning_objective_is_whole, objective_statement_leaves_whole immediate"


def _refused_at_end(conn, sql, args, word):
    """Refused by the time the transaction would end (the deferred checks run now), whether or not at once."""
    conn.execute("savepoint late")
    with pytest.raises(psycopg.errors.RaiseException, match=word):
        conn.execute(sql, args)
        conn.execute(NOW)
    conn.execute("rollback to savepoint late")
    conn.execute(NOW.replace("immediate", "deferred"))


def _as_person(conn):
    """A member of staff, named by the engine's own login role as the engine names the person it acts for: only through
    that door (or the website's) does a named person count (ADR 0125)."""
    staff, _ = a_member_of_staff(conn)
    conn.execute("set local session authorization app_engine")
    conn.execute("select set_config('app.changed_by', %s, true)", (f"staff:{staff}",))
    return staff


def test_a_row_on_a_rebuilt_topic_needs_a_maker_and_a_checker_or_a_persons_edit(conn, world):
    t = world
    _refused(conn, OBJECTIVE, (t, "GATE0-BARE", "G3", ON, None), "no_maker_and_checker")
    held = _passed(conn, t, "GATE0-HELD", status="rejected")  # the checker refused it
    _refused(conn, OBJECTIVE, (t, "GATE0-HELD", "G3", ON, held), "no_maker_and_checker")
    made = _objective(conn, t, ON, vouched=True)
    _refused(conn, "update learning_objective set title = 'Edited by a session.' where tenant_id = %s and code = %s",
             (t, made), "no_maker_and_checker")  # fmt: skip
    # the same writes, where the guard is off: a topic not switched on, and K2 although the list names it
    _objective(conn, t, OFF)
    _objective(conn, t, ON, band="K2")
    # a person's edit is a maker of its own, and marks the row educator-seen
    staff = _as_person(conn)
    conn.execute("update learning_objective set title = 'The child adds 2-digit numbers.' where tenant_id = %s"
                 " and code = %s", (t, made))  # fmt: skip
    seen = conn.execute(
        "select educator_seen_by from learning_objective where tenant_id = %s and code = %s", (t, made)
    ).fetchone()
    assert seen["educator_seen_by"] == staff


def test_an_objective_taught_in_a_rebuilt_grade_is_guarded_through_its_also_bands(conn, world):
    t = world
    taught = (
        "insert into learning_objective (tenant_id, code, band, also_bands, subject, unit, title, signal, subject_code,"
        " topic_code) values (%s, %s, %s, %s, 'Maths', 'gate0', 'The child adds two numbers.', 'adds', 'NUM', %s)"
    )
    _refused(conn, taught, (t, "GATE0-ALSO", "G2", ["G3"], ON), "no_maker_and_checker")  # taught in G3 too
    conn.execute(taught, (t, "GATE0-G1", "G2", ["G1"], ON))  # no grade of it is switched on for ON
    conn.execute(taught, (t, "GATE0-OFF", "G2", ["G3"], OFF))
    made = _objective(conn, t, ON, vouched=True)
    move = "update learning_objective set band = 'G2', also_bands = '{G3}' where tenant_id = %s and code = %s"
    _refused(conn, move, (t, made), "no_maker_and_checker")  # its band moved into also_bands, with no person
    _as_person(conn)
    conn.execute(move, (t, made))  # a person may move it
    conn.execute("reset session authorization")
    _refused(conn, "update learning_objective set title = 'Edited by a session.' where tenant_id = %s and code = %s",
             (t, made), "no_maker_and_checker")  # still guarded: G3 is one of its grades  # fmt: skip


def test_an_objective_on_a_rebuilt_topic_keeps_its_topic_and_subject(conn, world):
    t = world
    on = _objective(conn, t, ON, vouched=True)
    _as_person(conn)  # even a person may not take them away
    for column, word in (("topic_code", "no_topic"), ("subject_code", "no_subject")):
        _refused(conn, f"update learning_objective set {column} = null where tenant_id = %s and code = %s",
                 (t, on), word)  # fmt: skip
        for lo in (_objective(conn, t, OFF), _objective(conn, t, ON, band="K2")):
            conn.execute(
                f"update learning_objective set {column} = null where tenant_id = %s and code = %s", (t, lo)
            )


def test_a_retired_objective_on_a_rebuilt_topic_names_its_new_home_or_why(conn, world):
    t = world
    _as_person(conn)
    on, new_home = _objective(conn, t, ON), _objective(conn, t, ON)
    retire = "update learning_objective set retired = true where tenant_id = %s and code = %s"
    _refused(conn, retire, (t, on), "retired_without_pointer_or_reason")
    for lo in (_objective(conn, t, OFF), _objective(conn, t, ON, band="K2")):
        conn.execute(retire, (t, lo))
    conn.execute(
        "update learning_objective set retired = true, replaced_by = %s where tenant_id = %s and code = %s",
        (new_home, t, on),
    )
    conn.execute(
        "update learning_objective set retired = true, retire_reason = 'taught in Grade 4 now'"
        " where tenant_id = %s and code = %s",
        (t, new_home),
    )
    _refused(
        conn, "delete from learning_objective where tenant_id = %s and code = %s", (t, on), "retire_instead"
    )


def test_retiring_a_skill_never_loses_or_orphans_a_childs_evidence(conn, world):
    t = world
    child = a_child(conn)
    for _ in range(3):
        conn.execute(
            "insert into evidence_event (tenant_id, child_id, skill_code, rung_code, correct, channel, observed_at,"
            " confirmed_by) values (%s, %s, 'GATE0.SKILL.A', 'R24', true, 'teacher_override', now(), 'gate0 test')",
            (t, child),
        )
    count = "select count(*) n from evidence_event where tenant_id = %s and skill_code = 'GATE0.SKILL.A'"
    retire = (
        "update registry_skill set replaced_by = %s, retire_reason = %s where tenant_id = %s and code = %s"
    )
    _refused(conn, retire, (None, "merged", t, "GATE0.SKILL.A"), "orphans_evidence")
    conn.execute(retire, (None, "no longer taught", t, "GATE0.SKILL.C"))  # no evidence, no pointer needed
    _refused(conn, retire, ("GATE0.SKILL.C", "merged", t, "GATE0.SKILL.A"), "points_at_retired")
    conn.execute(retire, ("GATE0.SKILL.B", "merged into B", t, "GATE0.SKILL.A"))
    _refused(
        conn, retire, (None, "dropped", t, "GATE0.SKILL.B"), "orphans_evidence"
    )  # A's marks now lead to B
    assert conn.execute(count, (t,)).fetchone()["n"] == 3
    live = conn.execute(
        "select s.replaced_by from evidence_event e join registry_skill s on s.tenant_id = e.tenant_id"
        " and s.code = e.skill_code where e.tenant_id = %s and e.child_id = %s",
        (t, child),
    ).fetchall()
    assert [r["replaced_by"] for r in live] == ["GATE0.SKILL.B"] * 3
    conn.execute("savepoint gone")
    with pytest.raises(psycopg.errors.ForeignKeyViolation):
        conn.execute("delete from registry_skill where tenant_id = %s and code = 'GATE0.SKILL.A'", (t,))
    conn.execute("rollback to savepoint gone")


def test_a_link_to_no_framework_line_says_why(conn, world):
    t = world
    lo = _objective(conn, t, OFF)
    st = conn.execute(
        "select framework_code, code from framework_statement where tenant_id = %s limit 1", (t,)
    ).fetchone()
    link = (
        "insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, reason)"
        " values (%s, %s, %s, %s, %s, %s)"
    )
    conn.execute("savepoint try")
    with pytest.raises(psycopg.errors.CheckViolation):
        conn.execute(link, (t, lo, st["framework_code"], st["code"], "none", None))
    conn.execute("rollback to savepoint try")
    conn.execute(link, (t, lo, st["framework_code"], st["code"], "none", "no NCF line asks for this"))
    conn.execute("delete from objective_statement where tenant_id = %s and lo_code = %s", (t, lo))
    conn.execute(link, (t, lo, st["framework_code"], st["code"], "prepares", None))


def test_one_table_has_exactly_one_row_per_live_academic_g1_g4_objective(conn, world):
    t = world
    lo = _objective(conn, t, OFF)
    comp = _statement(conn, t, "competency")
    conn.execute(LINE, (t, lo, comp["f"], comp["s"], "meets", None))
    conn.execute(
        "update learning_objective set source_text = 'Add two numbers up to 20.', also_bands = '{G4}'"
        " where tenant_id = %s and code = %s",
        (t, lo),
    )
    k2 = _objective(conn, t, OFF, band="K2")
    taught = _objective(conn, t, OFF, band="K2")  # a K2 objective also taught in Grade 1 is on the sheet
    conn.execute(
        "update learning_objective set also_bands = '{G1}' where tenant_id = %s and code = %s", (t, taught)
    )
    gone = _objective(conn, t, OFF)
    conn.execute("update learning_objective set retired = true where tenant_id = %s and code = %s", (t, gone))
    want = conn.execute(
        "select count(*) n from learning_objective where tenant_id = %s and kind = 'academic' and not retired"
        " and (band = any(%s) or also_bands && %s)",
        (t, G1_G4, G1_G4),
    ).fetchone()["n"]
    got = conn.execute(
        "select count(*) n, count(distinct lo_code) d, bool_or(lo_code = %s) k2, bool_or(lo_code = %s) taught"
        " from one_table where tenant_id = %s",
        (k2, taught, t),
    ).fetchone()
    assert got == {"n": want, "d": want, "k2": False, "taught": True}
    row = conn.execute("select * from one_table where lo_code = %s", (lo,)).fetchone()
    assert {k: v for k, v in row.items() if k not in ("tenant_id", "lo_code")} == {
        "wording": "The child adds two numbers.", "bands": ["G3", "G4"], "subject": "NUM", "topic": OFF,
        "competency": comp["s"], "competency_reason": None, "source": "school line: Add two numbers up to 20.",
        "maker": None, "checker": None, "seen_by": None, "status": None,
        "activities": 0, "question_sets": 0, "marks": 0,
    }  # fmt: skip
    reads = conn.execute(
        "select distinct d.refobjid::regclass::text t from pg_rewrite r join pg_depend d on d.objid = r.oid"
        " where r.ev_class = 'public.one_table'::regclass and d.refobjid <> r.ev_class"
    ).fetchall()
    assert not [r["t"] for r in reads if r["t"].startswith("pii.")]
    options = conn.execute(
        "select reloptions from pg_class where oid = 'public.one_table'::regclass"
    ).fetchone()
    assert "security_invoker=true" in options["reloptions"]
