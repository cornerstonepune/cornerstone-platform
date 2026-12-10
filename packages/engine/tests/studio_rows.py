"""A Curriculum Studio build a test makes for itself (ADR 0211): Grade 9 maths from a framework of its own, with rows at
each step whose counts are known. Everything is made on the test's connection and rolled back with it."""

import json

from tests import rows

FW, GRADE, SUBJECT = "TST-STUDIO-FW", "G9", "NUM"


def a_build(conn) -> dict:
    """The build's id, a member of staff, the keys of its two links and its question link's id. The rows, by step
    (objectives, units and lessons keyed by code TST-LO-1..4, TST-U1..2, TST-L1..3):
    read: 3 statements of the framework, 2 at the grade's own level (`stmt.band_level` G9 = Stage X) and 1 at Stage Y;
    objectives: 3 live (2 machine, 1 the school's) and 1 retired; link: 2 machine links;
    units: 2 (one checked, one signed); lessons: 3 (draft, checked, live pre-educator); questions: 1 link."""
    t = rows.tenant(conn)
    staff, _ = rows.a_member_of_staff(conn)
    conn.execute(
        "insert into config (tenant_id, key, value, description) values (%s, 'stmt.band_level', %s, 't')"
        " on conflict (tenant_id, key) do update set value = config.value || excluded.value",
        (t, json.dumps({GRADE: ["Stage X"]})),
    )
    conn.execute(
        "insert into framework (tenant_id, code, name, publisher, kind) values (%s, %s, 'Test', 'Test', 'school')",
        (t, FW),
    )
    for code, level in (("S1", "Stage X"), ("S2", "Stage X"), ("S3", "Stage Y")):
        conn.execute(
            "insert into framework_statement (tenant_id, framework_code, code, kind, level_code, text)"
            " values (%s, %s, %s, 'learning_objective', %s, 'x')",
            (t, FW, code, level),
        )
    for code, source, retired in (
        ("TST-LO-1", "machine", False),
        ("TST-LO-2", "machine", False),
        ("TST-LO-3", "school", False),
        ("TST-LO-4", "machine", True),
    ):
        conn.execute(
            "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source,"
            " retired) values (%s, %s, %s, 'Maths', %s, 'u', 'the child can', 's', %s, %s)",
            (t, code, GRADE, SUBJECT, source, retired),
        )
    links = []
    for lo, st in (("TST-LO-1", "S1"), ("TST-LO-2", "S2")):
        conn.execute(
            "insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, source)"
            " values (%s, %s, %s, %s, 'meets', 'machine')",
            (t, lo, FW, st),
        )
        links.append(f"{lo}/{FW}/{st}")
    for code, ord_, status, signer in (("TST-U1", 1, "checked", None), ("TST-U2", 2, "signed", staff)):
        conn.execute(
            "insert into curriculum_unit (tenant_id, code, subject_code, grade, ord, title, status, made_by, checked_by,"
            " signed_by, signed_at) values (%s, %s, %s, %s, %s, 'T', %s, 'code:units v1', 'checker', %s,"
            " case when %s::uuid is null then null else now() end)",
            (t, code, SUBJECT, GRADE, ord_, status, signer, signer),
        )
    part = json.dumps({"minutes": 4, "steps": ["x y z"]})
    for code, lo, status, signer in (
        ("TST-L1", "TST-LO-1", "draft", None),
        ("TST-L2", "TST-LO-2", "checked", None),
        ("TST-L3", "TST-LO-3", "live", staff),
    ):
        conn.execute(
            "insert into lesson (tenant_id, code, unit_code, lo_code, ord, title, outcome, engage_kind, engage,"
            " understand, connect, minutes, as_made, status, made_by, checked_by, signed_by, signed_at, pre_educator)"
            " values (%s, %s, 'TST-U1', %s, %s, 'T', 'O', 'game', %s, %s, %s, 30, '{}', %s, 'skill.lesson v1',"
            " case when %s = 'draft' then null else 'skill.lesson.validate v1' end, %s,"
            " case when %s::uuid is null then null else now() end, %s::uuid is not null)",
            (t, code, lo, int(code[-1]), part, part, part, status, status, signer, signer, signer),
        )
    question = conn.execute(
        "insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by)"
        " values (%s, 'TST-SET', 'tpl', 'TST-LO-1', 'draft', 'code') returning id",
        (t,),
    ).fetchone()["id"]
    build = conn.execute(
        "insert into curriculum_build (tenant_id, subject_code, grade, source_kind, source_ref)"
        " values (%s, %s, %s, 'framework', %s) returning id",
        (t, SUBJECT, GRADE, FW),
    ).fetchone()["id"]
    return {"id": str(build), "staff": staff, "links": links, "question": str(question)}


def an_old_name(conn, lo: str, name: str) -> str:
    """The skill set educators taught objective `lo` by, named `name`, reaching it the way the school's questions do:
    a kind of question (that skill set, one template) linked to `lo` (`question_objective`, ADR 0195 item 3). Returns
    the skill set's code."""
    t = rows.tenant(conn)
    code = f"TST-SET-{lo}"
    conn.execute(
        "insert into skill (tenant_id, code, rung_code, name, learning_objective, difficulty, grade, descriptor)"
        " values (%s, %s, %s, %s, 'x', '{}', %s, 'x')",
        (t, code, f"TST-R-{lo}", name, GRADE),
    )
    conn.execute(
        "insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by)"
        " values (%s, %s, 'tpl', %s, 'draft', 'code')",
        (t, code, lo),
    )
    return code


def placed(conn, lo: str, unit: str, at: int) -> None:
    """Objective `lo` placed by the machine's step 5 in unit `unit`, at place `at`."""
    conn.execute(
        "update learning_objective set unit_code = %s, unit_ord = %s where tenant_id = %s and code = %s",
        (unit, at, rows.tenant(conn), lo),
    )


def an_old_name_by_its_skills(conn, lo: str, name: str) -> str:
    """The skill set educators taught objective `lo` by, named `name`, reached through the objective's own link to a
    registry skill (`learning_objective_skill`) that the skill set sits over (`skill.registry_codes`), with no kind of
    question linked to `lo` yet. Returns the skill set's code."""
    t = rows.tenant(conn)
    registry = rows.a_registry_skill(conn, t, "NUM.OPS.01")
    conn.execute(
        "insert into learning_objective_skill (tenant_id, lo_code, skill_code) values (%s, %s, %s)",
        (t, lo, registry),
    )
    code = f"TST-SET-R-{lo}"
    conn.execute(
        "insert into skill (tenant_id, code, rung_code, name, learning_objective, difficulty, grade, descriptor,"
        " registry_codes) values (%s, %s, %s, %s, 'x', '{}', %s, 'x', %s)",
        (t, code, f"TST-R2-{lo}", name, GRADE, [registry]),
    )
    return code
