"""Every family and student has a permanent number (supabase/migrations/20270621090000_family_and_student_numbers.sql, ADR 0305): the database
gives it, nobody types or changes it, and it is not given twice. Made-up rows, rolled back."""

import os

import psycopg.errors
import pytest

from engine.core import db
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.mark.core
@pytest.mark.parametrize("table", ["family", "child"])
def test_a_number_is_given_kept_and_never_reused(table):
    with db.connect() as c:
        t = rows.tenant(c)

        def made():
            return c.execute(f"insert into {table} (tenant_id) values (%s) returning id, no", (t,)).fetchone()

        first, second = made(), made()
        assert second["no"] > first["no"] > 0
        for sql in (
            f"update {table} set no = 1 where id = %s",
            f"insert into {table} (tenant_id, id, no) values ('{t}', %s, 1)",
        ):
            c.execute("savepoint s")
            with pytest.raises(psycopg.errors.GeneratedAlways):
                c.execute(sql, (first["id"],))
            c.execute("rollback to savepoint s")
        c.execute(f"delete from {table} where id = %s", (second["id"],))
        assert made()["no"] > second["no"]
        c.rollback()
