"""Starting a curriculum in the Studio (#1397, ADR 0211, drawing s2): a subject, a grade, a source (a framework already in
the library, or the school's own objectives) and the strands chosen become one `curriculum_build` row. Everything the
wizard offers is read from rows (subjects, grades, `framework` and its statements, `stmt.scope`, `stmt.band_level`), so a
second subject needs no code."""

from psycopg.errors import UniqueViolation

from engine.core import db
from engine.curriculum.studio import Refused

SOURCES = ("framework", "objectives")  # a textbook is a later slice


def begin(
    tenant: db.Id, by: db.Id, subject: str, grade: str, source_kind: str, source_ref: str,
    strands: list[str],
) -> str:  # fmt: skip
    """The build's row, committed on its own connection (the page then watches it); returns its id. Refused (409) when
    the school already builds that subject and grade from that source."""
    with db.connect() as conn:
        try:
            with conn.transaction():
                made = db.one(
                    conn,
                    "insert into curriculum_build (tenant_id, subject_code, grade, source_kind, source_ref, strands,"
                    " started_by) values (%s, %s, %s, %s, %s, %s, %s) returning id::text as id",
                    (tenant, subject, grade, source_kind, source_ref, strands, by),
                )["id"]
        except UniqueViolation as e:
            raise Refused(409, "This subject and grade is already being built from this source.") from e
        conn.commit()
    return made

