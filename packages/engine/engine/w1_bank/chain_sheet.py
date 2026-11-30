"""A subject's sheet (ADRs 0128, 0129): one seeded `config` row per subject, `chain.sheet.<SUBJECT>`, that every station
of the chain is given beside the core prompt. A new subject is a new row, never new code.

The row holds the exam (which loaded published lists the unit is measured against), the subject's own rules, its worked
examples (source line -> objectives) and which NCF curricular goals hold its competencies per grade. The topic list is
the subject's `topic` rows, read here, never copied into the row.
"""

from typing import Any

from engine.core import db

Sheet = dict[str, Any]
KEY = "chain.sheet.{subject}"
MAX_EXAMPLES = 50  # the one-page: 30 to 50 worked examples


class SheetError(Exception):
    """The subject has no sheet row, or its row is off the form: the chain does not run on it."""


def sheet(conn: db.Conn, t: db.Id, subject: str, grade: str) -> Sheet:
    """The subject's sheet for one grade: {subject, grade, rules, examples, topics: [{code, name}] in `ord` order,
    exam: [{framework, code, text}] the loaded published statements it names for this grade, competencies: [{code,
    text}] the competency statements under the grade's curricular goals}. Refuses a missing row or one with more than
    MAX_EXAMPLES examples (SheetError, naming the key)."""
    key = KEY.format(subject=subject)
    row = conn.execute("select value from config where tenant_id = %s and key = %s", (t, key)).fetchone()
    if not row:
        raise SheetError(f"no sheet row {key}")
    v = row["value"]
    if not isinstance(v, dict) or not {"exam", "rules", "examples", "competencies"} <= v.keys():
        raise SheetError(f"{key} is off its form: exam, rules, examples and competencies are required")
    if len(v["examples"]) > MAX_EXAMPLES:
        raise SheetError(f"{key} has {len(v['examples'])} examples; at most {MAX_EXAMPLES}")
    n = grade.removeprefix("G")
    exam = [
        {"framework": e["framework"], **r}
        for e in v["exam"]
        for r in conn.execute(
            "select code, text from framework_statement where tenant_id = %s and framework_code = %s and kind ="
            " 'learning_outcome' and level_code = %s and area = %s order by ord, code",
            (t, e["framework"], e["level"].format(grade=grade, n=n), e["area"]),
        )
    ]
    c = v["competencies"]
    competencies = conn.execute(
        "select code, text from framework_statement where tenant_id = %s and framework_code = %s and kind ="
        " 'competency' and parent_code = any(%s) order by ord, code",
        (t, c["framework"], c["goals"].get(grade, [])),
    ).fetchall()
    topics = conn.execute(
        "select code, name from topic where tenant_id = %s and subject_code = %s order by ord", (t, subject)
    ).fetchall()
    return {"subject": subject, "grade": grade, "rules": v["rules"], "examples": v["examples"],
            "topics": topics, "exam": exam, "competencies": competencies}  # fmt: skip


def shown(s: Sheet) -> dict[str, Any]:
    """What a station is given of the sheet: rules, examples and topics, by name. Never the exam (a station that saw its
    exam would be marked against what it was shown)."""
    return {"rules": s["rules"], "examples": s["examples"], "topics": [t["name"] for t in s["topics"]]}
