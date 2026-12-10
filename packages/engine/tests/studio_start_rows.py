"""What the Studio's start tests share (#1397, drawing s2): a framework in the library made by the test for a subject and
grade of its own, and the model faked at its adapter for steps 3 and 4. Everything is made on the test's connection and
rolled back with it. No grade, subject or framework here is the school's: the engine must take all of it from rows."""

import json

from engine.adapters import llm
from tests import rows

FW, GRADE = "TST-START-FW", "G9"
STRANDS = ("Number · Counting", "Geometry · Shapes")
PASS = {"verdict": "pass", "faults": []}


def a_library(conn, subject: str = "NUM", label: str = "Maths") -> dict:
    """Framework TST-START-FW for `subject` (stmt.scope), grade G9 at Stage X (stmt.band_level). Its statements at the
    grade's level: two in strand "Number · Counting" (S1, S2), one in "Geometry · Shapes" (S3); one more at Stage Y (S4),
    outside the grade. A subject not the school's is made, named `label`."""
    t = rows.tenant(conn)
    conn.execute(
        "insert into subject (tenant_id, code, name, label) values (%s, %s, %s, %s) on conflict do nothing",
        (t, subject, label, label),
    )
    conn.execute(
        "insert into config (tenant_id, key, value, description) values (%s, 'stmt.band_level', %s, 't')"
        " on conflict (tenant_id, key) do update set value = config.value || excluded.value",
        (t, json.dumps({GRADE: ["Stage X"]})),
    )
    conn.execute(
        "insert into config (tenant_id, key, value) values (%s, 'stmt.scope', %s) on conflict (tenant_id, key)"
        " do update set value = config.value || excluded.value",
        (t, json.dumps({FW: {"kinds": ["learning_objective"], "levels": ["Stage X"], "subject": subject}})),
    )
    conn.execute(
        "insert into framework (tenant_id, code, name, publisher, kind) values (%s, %s, 'Test framework', 'Test',"
        " 'international')",
        (t, FW),
    )
    for at, (code, level, area, text) in enumerate(
        (
            ("9Nc.01", "Stage X", STRANDS[0], "Count on and back in steps of ten"),
            ("9Nc.02", "Stage X", STRANDS[0], "Recognise the pattern in a sequence of tens"),
            ("9Gs.01", "Stage X", STRANDS[1], "Name and sort flat shapes by their sides"),
            ("10Nc.01", "Stage Y", STRANDS[0], "Count in steps of one hundred"),
        )
    ):
        conn.execute(
            "insert into framework_statement (tenant_id, framework_code, code, kind, level_code, area, text, ord)"
            " values (%s, %s, %s, 'learning_objective', %s, %s, %s, %s)",
            (t, FW, code, level, area, text, at),
        )
    return {"tenant": t, "subject": subject}


def model(monkeypatch) -> list[tuple[str, str]]:
    """The model, faked at its adapter: step 3 writes "The child shows how to …" from the line it is given and its checker passes it;
    step 4 says every statement meets the grade's first objective. Returns what was asked (about, purpose)."""
    asked: list[tuple[str, str]] = []

    def generate(conn, purpose, variables, version=None, stage=None, about="", **_):
        asked.append((about, purpose))
        if purpose.endswith(".validate"):
            return PASS
        if purpose == "statement_match":
            first = conn.execute(
                "select code from learning_objective where band = %s and not retired order by code limit 1",
                (GRADE,),
            ).fetchone()
            return {
                "matches": [
                    {"objective_code": first["code"], "relation": "meets", "confidence": 0.9, "reason": "r"}
                ]
            }
        line = variables["inputs"].get("part") or variables["inputs"]["text"]
        return {
            "text": f"The child shows how to {line[0].lower()}{line[1:].rstrip('.')} with counters.",
            "signal": "Foundational",
            "source": "school-syllabus",
            "source_text": line,
            "confidence": "high",
            "assumption": "",
        }

    monkeypatch.setattr(llm, "generate", generate)
    return asked
