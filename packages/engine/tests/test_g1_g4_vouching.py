"""ADR 0125, second pass: who may vouch for a row on a rebuilt topic, and what a proposal vouches for.

A person counts only through the engine's or the website's own login role (ADR 0046): the owner, a superuser, a
migration or a chat session that names a member of staff is no person. A proposal vouches for the one row it names, of
its own kind, with a maker and a different checker (or a person's yes), written through the engine's role, its newest
decision a pass. A link needs the same as an objective, a framework line included (kind lo_statement). A topic is
switched on only when its rows are clean, and off only by a person. A live objective there ends every change with a
competency line and a source it can name (ADRs 0126, 0128). A person's edit through the engine's door is kept as theirs;
the same edit from a script is refused. Each forbidden write is also made off the topic, or on K2, and succeeds. Each
test rolls back.
"""

import json
from pathlib import Path

from engine.core import history
from tests import test_g1_g4_guards as g
from tests.rows import a_child, a_member_of_staff

pytestmark = g.pytestmark
conn, world = g.conn, g.world
ON, OFF, OBJECTIVE, LINE = g.ON, g.OFF, g.OBJECTIVE, g.LINE
SCOREBOARD = Path(__file__).resolve().parents[3] / "docs" / "loop" / "notes" / "g1-g4-scoreboard.sql"
REFUSED = "no_maker_and_checker"


def _decide(conn, t, about, status, staff=None):
    """A later row of the ledger about a proposal (a person's yes, an apply, a revert), through the engine's role."""
    conn.execute("set local session authorization app_engine")
    conn.execute(
        "insert into curriculum_proposal (tenant_id, about, run_id, kind, subject_code, status, staff_id, machine)"
        " select tenant_id, id, run_id, kind, subject_code, %s, %s, 'gate0 test' from curriculum_proposal where id = %s",
        (status, staff, about),
    )
    conn.execute("reset session authorization")


def test_only_the_engines_own_login_naming_a_person_counts_as_a_person(conn, world):
    t = world
    staff, _ = a_member_of_staff(conn)
    conn.execute(
        "select set_config('app.changed_by', %s, true), set_config('app.staff_id', %s, true)",
        (f"curriculum_edit staff:{staff}", str(staff)),
    )
    bare = (t, "GATE0-BARE", "G3", ON, None)
    g._refused(
        conn, OBJECTIVE, bare, REFUSED
    )  # the owner's connection naming a member of staff, as a script would
    conn.execute(
        "set local role app_engine"
    )  # a role taken on inside the owner's connection is still the owner's
    g._refused(conn, OBJECTIVE, bare, REFUSED)
    conn.execute("reset role")
    g._objective(conn, t, OFF)
    g._objective(conn, t, ON, band="K2")
    conn.execute("set local session authorization app_engine")
    conn.execute(OBJECTIVE, bare)
    row = conn.execute("select educator_seen_by from learning_objective where code = 'GATE0-BARE'").fetchone()
    assert row["educator_seen_by"] == staff


def test_a_passed_proposal_vouches_only_for_the_one_row_it_names(conn, world):
    t = world
    staff, _ = a_member_of_staff(conn)

    def lo(code, p, topic=ON, band="G3"):
        return (t, code, band, topic, p)

    forged = conn.execute(
        "insert into curriculum_proposal (tenant_id, run_id, kind, subject_code, proposal, proposer, validator, status,"
        " machine, written_as) values (%s, gen_random_uuid(), 'objective', 'NUM', '{\"objective_code\": \"GATE0-A\"}',"
        " 'm v1', 'c v1', 'auto_passed', 'gate0 test', 'app_engine') returning id",
        (t,),
    ).fetchone()["id"]  # the owner's connection claiming the engine wrote it: the database writes who did
    g._refused(conn, OBJECTIVE, lo("GATE0-A", forged), REFUSED)
    named = g._passed(conn, t, "GATE0-A")
    conn.execute(OBJECTIVE, lo("GATE0-A", named))
    g._refused(conn, "update learning_objective set band = 'K2' where tenant_id = %s and code = 'GATE0-A'", (t,),
               REFUSED)  # moved to K2 to escape, with no person and no new proposal  # fmt: skip
    g._refused(conn, OBJECTIVE, lo("GATE0-B", named), REFUSED)  # it names another row
    seen = g._row("GATE0-C")
    for body in (
        {"objective_text": seen["title"]},  # its words alone
        {"objective_code": "GATE0-C"},  # its code alone
        {
            "objective_code": "GATE0-C",
            "objective_text": seen["title"],
            "row": {**seen, "title": "The child takes away."},
        },
        {"objective_code": "GATE0-C", "row": {**seen, "topic_code": OFF}},  # the checker saw another topic
        {"objective_code": "GATE0-C", "row": {**seen, "kind": "routine"}},
        {
            "objective_code": "GATE0-C",
            "row": {k: v for k, v in seen.items() if k != "no_source"},
        },  # not whole
    ):  # what was checked is not what is written
        g._refused(conn, OBJECTIVE, lo("GATE0-C", g._passed(conn, t, None, body=body)), REFUSED)
    whole = g._passed(conn, t, "GATE0-C")
    conn.execute(OBJECTIVE, lo("GATE0-C", whole))
    g._refused(conn, OBJECTIVE, lo("GATE0-D", whole), REFUSED)  # the same proposal, a second row
    bad = [
        g._passed(conn, t, "GATE0-E", kind="material"),  # a proposal of another kind
        g._passed(conn, t, "GATE0-E", maker="same v1", checker="same v1"),  # its maker is its checker
        g._passed(conn, t, "GATE0-E", checker=" "),  # code alone, no checker
        g._passed(conn, t, "GATE0-E", door="postgres"),  # written by the owner's connection, not the engine's
    ]
    reverted = g._passed(conn, t, "GATE0-E")
    _decide(conn, t, reverted, "applied")
    _decide(conn, t, reverted, "reverted")  # its newest decision, not its first row, says where it stands
    for p in [*bad, reverted]:
        g._refused(conn, OBJECTIVE, lo("GATE0-E", p), REFUSED)
    waited = g._passed(conn, t, "GATE0-F", status="needs_person", checker="")
    _decide(conn, t, waited, "approved", staff)  # a person's yes is its checker
    conn.execute(OBJECTIVE, lo("GATE0-F", waited))
    for i, p in enumerate([named, *bad, reverted]):  # off the topic, and on K2, every one is taken as today
        conn.execute(OBJECTIVE, lo(f"GATE0-OFF{i}", p, topic=OFF))
        conn.execute(OBJECTIVE, lo(f"GATE0-K{i}", p, band="K2"))


def test_a_link_on_a_rebuilt_topic_needs_a_passed_proposal_of_its_own_or_a_person(conn, world):
    t = world
    on, off = g._objective(conn, t, ON, vouched=True), g._objective(conn, t, OFF)
    activity = conn.execute(
        "select code from activity where tenant_id = %s order by code limit 1", (t,)
    ).fetchone()
    st, other = g._statement(conn, t, "competency"), g._statement(conn, t, "competency", 1)
    qs = conn.execute("select code from skill where tenant_id = %s limit 1", (t,)).fetchone()
    home = "insert into learning_objective_skill (tenant_id, lo_code, skill_code, source, proposal_id) values (%s, %s, %s, 'machine', %s)"  # fmt: skip
    act = "insert into activity_objective (tenant_id, activity_code, lo_code, ord, source, proposal_id) values (%s, %s, %s, %s, 'machine', %s)"  # fmt: skip
    line = "insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, source) values (%s, %s, %s, %s, 'meets', 'machine')"  # fmt: skip
    question_set = "update skill set lo_code = %s where tenant_id = %s and code = %s"
    for lo in (on, off):  # with no maker and checker: refused on the topic, taken off it
        writes = [
            (home, (t, lo, "GATE0.SKILL.A", None)),
            (act, (t, activity["code"], lo, 900, None)),
            (line, (t, lo, st["f"], st["s"])),
            (question_set, (lo, t, qs["code"])),
        ]
        for sql, args in writes:
            if lo == on:
                g._refused(conn, sql, args, REFUSED)
            else:
                conn.execute(sql, args)
    homed = g._passed(conn, t, None, kind="lo_skill", subject=on, body={"skills": ["GATE0.SKILL.A"]})
    g._refused(conn, home, (t, on, "GATE0.SKILL.B", homed), REFUSED)  # not the skill it names
    conn.execute(home, (t, on, "GATE0.SKILL.A", homed))
    misnamed = g._passed(conn, t, None, subject=activity["code"],
                         body={"objective_code": on, "objective_text": "The child takes away."})  # fmt: skip
    g._refused(
        conn, act, (t, activity["code"], on, 901, misnamed), REFUSED
    )  # its words are another objective's
    linked = g._passed(conn, t, on, subject=activity["code"])
    conn.execute(act, (t, activity["code"], on, 901, linked))
    placed = "insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, source, proposal_id) values (%s, %s, %s, %s, %s, 'machine', %s)"  # fmt: skip
    stated = g._passed(conn, t, None, kind="lo_statement", subject=on,
                       body={"framework": other["f"], "statement": other["s"], "relation": "meets"})  # fmt: skip
    g._refused(
        conn, placed, (t, on, other["f"], other["s"], "extends", stated), REFUSED
    )  # not the relation it names
    conn.execute(placed, (t, on, other["f"], other["s"], "meets", stated))  # the place station's line
    one = "where tenant_id = %s and lo_code = %s"
    for sql in (f"update learning_objective_skill set skill_code = 'GATE0.SKILL.B' {one}",
                f"delete from learning_objective_skill {one}", f"delete from activity_objective {one}"):  # fmt: skip
        g._refused(conn, sql, (t, on), REFUSED)
    staff = g._as_person(conn)  # a person may make, change and remove each
    conn.execute(line, (t, on, st["f"], st["s"]))
    conn.execute(question_set, (on, t, qs["code"]))
    conn.execute(f"update learning_objective_skill set skill_code = 'GATE0.SKILL.B' {one}", (t, on))
    conn.execute(
        home, (t, on, "GATE0.SKILL.C", None)
    )  # an old skill's link more: their number is no longer a rule
    conn.execute(f"delete from activity_objective {one}", (t, on))
    seen = conn.execute(f"select educator_seen_by s from objective_statement {one}", (t, on)).fetchone()
    assert seen["s"] == staff


def test_a_topic_is_switched_on_only_when_its_rows_are_clean_and_off_only_by_a_person(conn, world):
    t = world
    topics = "update config set value = %s where tenant_id = %s and key = 'rebuild.topics'"
    both = json.dumps([{"band": "G3", "topic": ON}, {"band": "G3", "topic": OFF}])
    g._as_person(conn)
    lo = g._objective(conn, t, OFF)
    comp, second, goal = g._statement(conn, t, "competency"), g._statement(conn, t, "competency", 1), g._statement(conn, t, "curricular_goal")  # fmt: skip
    conn.execute(LINE, (t, lo, comp["f"], comp["s"], "meets", None))
    conn.execute("update learning_objective set source_text = 'Add two numbers up to 20.' where tenant_id = %s and code = %s",
                 (t, lo))  # fmt: skip
    checked = g._passed(conn, t, None, body={"objective_code": lo, "row": g._row(lo, OFF, source_text="Add two numbers up to 20.")})  # fmt: skip
    one_more = [  # ADR 0126: exactly one competency line, and an objective there is academic
        (LINE, (t, lo, second["f"], second["s"], "meets", None), "competency_lines"),  # two competencies
        (
            LINE,
            (t, lo, goal["f"], goal["s"], "none", "no NCF competency asks for this"),
            "competency_lines",
        ),  # and a none
        (
            "update learning_objective set kind = 'routine' where tenant_id = %s and code = %s",
            (t, lo),
            "not_academic",
        ),
    ]
    dirty = [
        (
            "delete from objective_statement where tenant_id = %s and lo_code = %s",
            (t, lo),
        ),  # no competency line
        (
            "update learning_objective set source_text = null where tenant_id = %s and code = %s",
            (t, lo),
        ),  # no source
        ("update learning_objective set subject_code = null where tenant_id = %s and code = %s", (t, lo)),
        ("update learning_objective set subject_code = 'HIN' where tenant_id = %s and code = %s", (t, lo)),
        # a write by the owner's connection: no person, and no proposal
        (
            "update learning_objective set title = 'The child adds.' where tenant_id = %s and code = %s",
            (t, lo),
            1,
        ),
        # the same, with a proposal whose checker saw the old words
        (
            "update learning_objective set title = 'The child adds.', proposal_id = %s where tenant_id = %s and code = %s",
            (checked, t, lo),
            1,
        ),
        *[(sql, args) for sql, args, _ in one_more],
    ]
    for sql, args, *owner in dirty:
        conn.execute("savepoint dirty")
        if owner:
            conn.execute("reset session authorization")
        conn.execute(sql, args)
        g._refused(conn, topics, (both, t), "switch_on_dirty")
        conn.execute("rollback to savepoint dirty")
    conn.execute(topics, (both, t))  # clean: switched on
    for sql, args, word in one_more:  # and now on, each is refused, even a person's
        g._refused_at_end(conn, sql, args, word)
    conn.execute("reset session authorization")
    for sql, args in (
        (topics, (json.dumps([{"band": "G3", "topic": ON}]), t)),
        (
            'update config set value = \'["G1", "G2", "G4"]\' where tenant_id = %s and key = \'rebuild.bands\'',
            (t,),
        ),
        ("delete from config where tenant_id = %s and key = 'rebuild.topics'", (t,)),
    ):
        g._refused(conn, sql, args, "switch_off_needs_person")
    g._objective(conn, t, OFF, band="K2")  # a dirty K2 row: an entry naming K2 switches nothing on
    conn.execute(topics, (json.dumps([*json.loads(both), {"band": "K2", "topic": OFF}]), t))
    g._as_person(conn)
    conn.execute(topics, ("[]", t))


def test_an_objective_on_a_rebuilt_topic_is_of_its_topics_subject(conn, world):
    t = world
    g._as_person(conn)
    move = "update learning_objective set subject_code = 'HIN' where tenant_id = %s and code = %s"
    g._refused(conn, move, (t, g._objective(conn, t, ON)), "subject_not_topics")
    conn.execute(move, (t, g._objective(conn, t, OFF)))
    conn.execute(move, (t, g._objective(conn, t, ON, band="K2")))


def test_an_objective_on_a_rebuilt_topic_ends_every_change_with_a_competency_line_and_a_source(conn, world):
    t = world
    g._as_person(conn)
    now = "set constraints learning_objective_is_whole, objective_statement_leaves_whole immediate"
    lo, _, _ = g._objective(conn, t, ON), g._objective(conn, t, OFF), g._objective(conn, t, ON, band="K2")
    g._refused(conn, now, None, "no_competency")  # as the transaction would end
    goal, outcome = g._statement(conn, t, "curricular_goal"), g._statement(conn, t, "learning_outcome")
    conn.execute(LINE, (t, lo, goal["f"], goal["s"], "none", "no NCF competency asks for this step"))
    g._refused(conn, now, None, "no_source")
    conn.execute(
        LINE, (t, lo, outcome["f"], outcome["s"], "meets", None)
    )  # a published outcome is its source
    conn.execute(now)  # whole, and the off-topic and K2 rows bare as today
    gone = "delete from objective_statement where tenant_id = %s and lo_code = %s and statement_code = %s"
    g._refused(conn, gone, (t, lo, outcome["s"]), "no_source")
    conn.execute("update learning_objective set no_source = true where tenant_id = %s and code = %s", (t, lo))
    conn.execute(gone, (t, lo, outcome["s"]))  # it says the system made it with no source
    g._refused(conn, gone, (t, lo, goal["s"]), "no_competency")


def test_a_persons_edit_through_the_engines_door_is_kept_and_the_same_edit_from_a_script_is_refused(
    conn, world
):
    t = world
    lo = g._objective(conn, t, ON, vouched=True)
    was, now = g._statement(conn, t, "competency"), g._statement(conn, t, "competency", 1)
    staff = g._as_person(conn)
    conn.execute(LINE, (t, lo, was["f"], was["s"], "meets", None))
    conn.execute("reset session authorization")
    one = "where tenant_id = %s and code = %s"
    edits = [  # wording, competency, topic: what the sheet's read-back files (ADR 0128)
        (f"update learning_objective set title = 'The child adds 2-digit numbers.' {one}", (t, lo)),
        (
            "update objective_statement set statement_code = %s where tenant_id = %s and lo_code = %s",
            (now["s"], t, lo),
        ),
        (f"update learning_objective set topic_code = %s {one}", (OFF, t, lo)),
    ]
    history.by(conn, f"curriculum_edit staff:{staff}")  # a script on the owner's connection naming the person
    for sql, args in edits:
        g._refused(conn, sql, args, REFUSED)
    conn.execute("set local session authorization app_engine")  # the engine's door, naming the same person
    for sql, args in edits:
        conn.execute(sql, args)
    row = conn.execute(
        "select o.title, o.topic_code, o.educator_seen_by lo_by, s.statement_code, s.educator_seen_by line_by"
        " from learning_objective o join objective_statement s on s.tenant_id = o.tenant_id and s.lo_code = o.code"
        " where o.tenant_id = %s and o.code = %s",
        (t, lo),
    ).fetchone()
    assert row == {"title": "The child adds 2-digit numbers.", "topic_code": OFF, "lo_by": staff,
                   "statement_code": now["s"], "line_by": staff}  # fmt: skip
    kept = conn.execute(
        "select staff_id from change_log where tenant_id = %s and table_name = 'learning_objective' and row_id = %s",
        (t, lo),
    ).fetchall()
    assert kept and {r["staff_id"] for r in kept} == {staff}


def _board(conn):
    return {r["id"]: r["today"] for r in conn.execute(SCOREBOARD.read_text()).fetchall()}


def test_a_mark_is_never_refused_and_a_row_slipped_past_the_guards_is_counted(conn, world):
    t = world
    before = _board(conn)
    conn.execute("alter table learning_objective disable trigger user")  # a superuser's bypass of every guard
    conn.execute(OBJECTIVE, (t, "GATE0-SLIPPED", "G3", ON, None))
    conn.execute("alter table learning_objective enable trigger user")
    g._as_person(conn)
    two, routine = g._objective(conn, t, ON), g._objective(conn, t, ON)
    comp, second = g._statement(conn, t, "competency"), g._statement(conn, t, "competency", 1)
    for lo in (two, routine):  # whole, made by a person
        conn.execute(LINE, (t, lo, comp["f"], comp["s"], "meets", None))
        conn.execute(
            "update learning_objective set source_text = 'Add.' where tenant_id = %s and code = %s", (t, lo)
        )
    conn.execute("reset session authorization")
    conn.execute(g.NOW)
    conn.execute("alter table objective_statement disable trigger user")
    conn.execute(LINE, (t, two, second["f"], second["s"], "meets", None))  # a second competency, slipped in
    conn.execute("alter table objective_statement enable trigger user")
    conn.execute("alter table learning_objective disable trigger user")
    conn.execute(
        "update learning_objective set kind = 'routine' where tenant_id = %s and code = %s", (t, routine)
    )
    conn.execute("alter table learning_objective enable trigger user")
    conn.execute(
        "update registry_skill set retire_reason = 'no longer taught' where tenant_id = %s and code = 'GATE0.SKILL.C'",
        (t,),
    )
    conn.execute(
        "insert into evidence_event (tenant_id, child_id, skill_code, rung_code, correct, channel, observed_at,"
        " confirmed_by) values (%s, %s, 'GATE0.SKILL.C', 'R24', true, 'teacher_override', now(), 'gate0 test')",
        (t, a_child(conn)),
    )  # a child's mark is kept, and counted until the skill is given a pointer
    after = _board(conn)
    assert (after["E3"] - before["E3"], after["V1"] - before["V1"]) == (
        1,
        4,
    )  # the slipped, the routine, the two-line objective and its slipped line


def test_only_the_ncf_framework_named_in_config_holds_competencies(conn, world):
    t = world
    comp = g._statement(conn, t, "competency")  # NCF's, before another framework holds one
    conn.execute(
        "insert into framework (tenant_id, code, name, publisher, kind) values (%s, 'GATE0-MARKS', 'Marks', 'gate0',"
        " 'school')",
        (t,),
    )  # a framework added later, with a row of kind competency (a child's mark, a school's list)
    conn.execute(
        "insert into framework_statement (tenant_id, framework_code, code, kind, text) values (%s, 'GATE0-MARKS',"
        " 'C1', 'competency', 'Adds.'), (%s, 'GATE0-MARKS', 'C2', 'competency', 'Counts.')",
        (t, t),
    )
    g._as_person(conn)
    on, off = g._objective(conn, t, ON), g._objective(conn, t, OFF)
    for lo in (on, off):
        conn.execute(
            "update learning_objective set source_text = 'Add.' where tenant_id = %s and code = %s", (t, lo)
        )
        conn.execute(LINE, (t, lo, "GATE0-MARKS", "C1", "meets", None))
    g._refused_at_end(conn, "select 1", None, "no_competency")  # it is no competency line
    g._refused_at_end(
        conn, LINE, (t, on, "GATE0-MARKS", "C2", "none", "none fits"), "no_competency"
    )  # nor its none
    conn.execute("delete from objective_statement where tenant_id = %s and lo_code = %s", (t, on))
    conn.execute(LINE, (t, on, comp["f"], comp["s"], "meets", None))
    conn.execute(g.NOW)
    g._refused(conn, "update config set value = %s where tenant_id = %s and key = 'rebuild.topics'",
               (json.dumps([{"band": "G3", "topic": ON}, {"band": "G3", "topic": OFF}]), t), "switch_on_dirty")  # fmt: skip
    conn.execute("reset session authorization")
    g._refused(conn, "update config set value = '\"GATE0-MARKS\"' where tenant_id = %s and key = 'rebuild.competency_framework'",
               (t,), "needs_person")  # which framework holds them is a person's edit  # fmt: skip
