"""What the copies read from one scanned file came to (N8): each copy's score by its child's class and roll number,
and every answer as the reader left it — for a person on the site, or a session through the engine's API, without the
database and never with a name (rule 6). Reading the copies is `copies.read`'s; this only reports on it.
"""

from pathlib import Path

from engine.w3_read import copies


def tally(conn, capture_id) -> dict:
    """What the engine made of one copy's answers: right, read right and waiting, read wrong, read blank, or not
    read at all (`unclear`) — the reason each waits is its own (`marking.mark_read`). Each answer not `left_out` (an
    educator took its question out of the marks) is in one of those counts: one read wrong or blank that a person judged right is right, and one a reason's trust settled wrong or
    blank (ADR 0137: no reason to wait is left on it) is wrong or blank, not unclear. `waiting` is every answer not
    right, less those settled ones, which no person is asked about; one a person has since typed wrong or blank is
    still in it, as it always was (`tests/test_copies.py` holds that count), so it is not `answer_standing`'s."""
    return conn.execute(
        "select count(*) filter (where status = 'correct' and not o) as right,"
        " count(*) filter (where status <> 'correct' and not o and w.why like 'read as a right%%')"
        "   as right_waiting,"
        " count(*) filter (where status <> 'correct' and not o and (w.why like 'read as a wrong%%'"
        "   or (status = 'wrong' and w.why = ''))) as wrong,"
        " count(*) filter (where status <> 'correct' and not o and (w.why like 'read as blank%%'"
        "   or (status = 'blank' and w.why = ''))) as blank,"
        " count(*) filter (where status <> 'correct' and not o and w.why not like 'read as%%'"
        "   and not (status in ('wrong', 'blank') and w.why = '')) as unclear,"
        " count(*) filter (where status <> 'correct' and not o and not (status in ('wrong', 'blank') and w.why = ''))"
        "   as waiting,"
        " count(*) filter (where o) as left_out"
        " from item_result, lateral (select coalesce(raw_read::jsonb ->> 'why', '') as why) w,"
        " lateral (select exists (select 1 from answer_left_out x where x.item_result_id = item_result.id) as o) l(o)"
        " where capture_id = %s",
        (capture_id,),
    ).fetchone()


def of_scan(conn, name: str) -> list[dict]:
    """Every copy read from one scanned file, in file order, as its child's class and roll number (never a name,
    rule 6), the worksheet, and what the engine made of its answers (`tally`): the per-child score of a scan, for
    whoever needs it without the database — a person on the site, or a session through the engine's API."""
    stem = Path(name).stem
    rows = conn.execute(
        "select c.id as capture_id, c.path, ch.section, ch.roll_no, coalesce(t.code, t.batch_id) as code,"
        " (select count(*) from item_result r where r.capture_id = c.id) as answers"
        " from capture c join sheet_instance si on si.id = c.sheet_instance_id"
        " join sheet_template t on t.id = si.sheet_template_id left join child_now ch on ch.id = si.child_id"
        " where c.superseded_by is null and (c.path like %s or c.path like %s) order by c.path",
        (copies._home(copies.CUT / stem) + "/%", copies._home(copies.WAS_CUT / stem) + "/%"),
    ).fetchall()
    out = []
    for r in rows:
        t = tally(conn, r["capture_id"])
        out.append({"copy": Path(r["path"]).name.split("-")[0], "section": r["section"], "roll_no": r["roll_no"],
                    "code": r["code"], "capture_id": str(r["capture_id"]), "answers": r["answers"],
                    "right": t["right"] + t["right_waiting"], "wrong": t["wrong"], "blank": t["blank"],
                    "unclear": t["unclear"], "waiting": t["waiting"], "left_out": t["left_out"]})  # fmt: skip
    return out


def readings(conn, capture_id) -> list[dict]:
    """Every answer on one read copy as the reader left it — its state, why it waits, how many boxes the paper
    printed and how many held ink at the line it was read at (`read.ink_line`, ADR 0083), what the reader saw — with
    no name and no image: what someone improving the reader needs to see why answers came back unclear, through the
    engine's API."""
    rows = conn.execute(
        "select i.item_key, r.rid, r.status, r.raw_read::jsonb as raw"
        " from item_result r join item i on i.id = r.item_id where r.capture_id = %s order by i.item_key, r.rid",
        (capture_id,),
    ).fetchall()
    keep = (
        "page",
        "file_page",
        "answer_state",
        "why",
        "child_answer",
        "guess",
        "confidence",
        "boxes",
        "inked",
        "ink_line",
        "seen",
        "working_shown",
    )
    return [
        {
            "item": r["item_key"],
            "answer": r["rid"],
            "status": r["status"],
            **{k: (r["raw"] or {}).get(k) for k in keep},
        }
        for r in rows
    ]
