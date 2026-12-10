"""`engine report work-back`: every confirmed wrong answer on a question that states its numbers, worked back from the
person's reading (ADR 0203 item 4). Code only: `assess/work_back.py` names the step, or says none. An answer whose
reading has not changed since it was worked back is left as it is."""

from psycopg.types.json import Jsonb

from engine.assess.work_back import work_back
from engine.core import db

READING = """coalesce((select rc.human_read from read_correction rc where rc.item_result_id = r.id
                        order by rc.created_at desc limit 1), r.raw_read::jsonb ->> 'child_answer', '')"""


def fill(conn: db.Conn) -> tuple[int, int]:
    """(answers worked back now, of them explained). Answers already worked back on the same reading are skipped."""
    rows = conn.execute(
        f"""select r.id, i.spec, {READING} as reading, r.work_back ->> 'reading' as was
            from item_result r join item i on i.id = r.item_id
            where r.confirmed_at is not null and r.status = 'wrong' and i.spec ? 'a' and i.spec ? 'b'"""
    ).fetchall()
    done, named = 0, 0
    for r in rows:
        if r["was"] is not None and r["was"] == r["reading"]:
            continue
        found = work_back(r["spec"], r["reading"])
        conn.execute(
            "update item_result set work_back = %s where id = %s",
            (Jsonb({"reading": r["reading"], **(found or {})}), r["id"]),
        )
        done, named = done + 1, named + (found is not None)
    conn.commit()
    return done, named
