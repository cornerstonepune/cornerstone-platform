"""The Curriculum Studio's engine (ADR 0211): the builds a school has, each with its chain of steps and gates (the rows of
`curriculum_step`, ADR 0195 order). Pages and the `curriculum run` workflow read and write through here."""

from typing import Any

from engine.core import db


def builds(conn: db.Conn, tenant: db.Id) -> list[dict[str, Any]]:
    """Every build of the school, by subject then grade, each with its chain in order."""
    steps = conn.execute(
        "select key, ord, name, kind, prompt_purpose, output_table from curriculum_step where tenant_id = %s order by ord",
        (tenant,),
    ).fetchall()
    out = []
    for b in conn.execute(
        "select id, subject_code, grade, source_kind, source_ref, strands, started_at from curriculum_build"
        " where tenant_id = %s order by subject_code, grade, started_at",
        (tenant,),
    ).fetchall():
        out.append(
            {
                "id": str(b["id"]),
                "subject": b["subject_code"],
                "grade": b["grade"],
                "source_kind": b["source_kind"],
                "source_ref": b["source_ref"],
                "strands": list(b["strands"]),
                "started_at": b["started_at"].isoformat(),
                "steps": [
                    {"key": s["key"], "ord": s["ord"], "name": s["name"], "kind": s["kind"]} for s in steps
                ],
            }
        )
    return out
