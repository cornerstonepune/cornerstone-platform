"""A child's grade: this school year's `year_programme` row (ADR 0194 item 3, ADR 0217). The one writer for the
engine's loaders that place a child in a class (roster, people); the family importer and tidy write their own rows."""

from typing import Any

from engine.core import db


def place(conn: db.Conn, child: Any, class_id: Any, grade: str, by: str) -> None:
    """`child`'s programme in the year of `class_id` is `grade`, on the class's campus: made when there is none (a new
    child, from the file), the grade changed when there is one."""
    conn.execute(
        "insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, intake, set_by,"
        " recorded_by) select sc.tenant_id, %s, sc.academic_year_id, %s, sc.campus_id, 'new', 'file', %s"
        " from school_class sc where sc.id = %s"
        " on conflict (child_id, academic_year_id) do update set grade_code = excluded.grade_code"
        " where year_programme.grade_code is distinct from excluded.grade_code",
        (child, grade, by, class_id),
    )
