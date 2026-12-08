"""A question left out of an assessment's marks, and put back (ADR 0168, drawing S22 R9a/R9b): the educator's word, once,
for every child's paper of the assessment, kept as a row of the one history log (table `assessment`, op `leave_out` or
`put_back`, row the assessment's key). The newest row for a question stands; both stay. In the same transaction every
child of the assessment has `child_skill_state` rebuilt, so levels and next difficulty move at once. The views of
migration 20270306090000 (`paper_assessment`, `question_left_out`, `answer_left_out`) are the reading side.
"""

import uuid

from engine.core import history, who

WHY = ("format", "printing", "not_taught", "other")


def _find(conn, key: str, answer: str) -> dict:
    """The answer's paper, item, box and number, when `answer` is an answer of the assessment `key` and its question
    has a number on the page; else a refusal in words."""
    try:
        uuid.UUID(str(answer))
    except ValueError:
        raise ValueError("there is no such answer") from None
    row = conn.execute(
        "select r.tenant_id, r.rid, r.item_id, i.template, i.responses, pa.assessment_key,"
        " public.result_slot(i.item_key, r.raw_read::jsonb) as slot"
        " from item_result r join item i on i.id = r.item_id join capture c on c.id = r.capture_id"
        " join paper_assessment pa on pa.sheet_instance_id = c.sheet_instance_id where r.id = %s",
        (answer,),
    ).fetchone()
    if not row:
        raise ValueError("there is no such answer")
    if row["assessment_key"] != key:
        raise ValueError("this answer is not on a paper of that assessment")
    if not row["slot"]:
        raise ValueError("this question has no number on the page, so it cannot be left out")
    return row


def _label(row: dict, rid: str) -> str:
    boxes = [r["rid"] for r in row["responses"]]
    if rid not in boxes:
        raise ValueError("this answer is not one of its question's boxes")
    return row["slot"] + (chr(96 + boxes.index(rid) + 1) if len(boxes) > 1 else "")


def _out(conn, row: dict, key: str, rid: str) -> bool:
    return bool(
        conn.execute(
            "select 1 from question_left_out where tenant_id = %s and assessment_key = %s and slot = %s"
            " and rid = %s and template = %s",
            (row["tenant_id"], key, row["slot"], rid, row["template"]),
        ).fetchone()
    )


def _rebuild(conn, key: str, tenant) -> int:
    kids = [
        r["child_id"]
        for r in conn.execute(
            "select distinct child_id from paper_assessment where assessment_key = %s and tenant_id = %s"
            " and child_id is not null order by child_id",
            (key, tenant),
        )
    ]
    for child in kids:
        conn.execute("select rebuild_child_skill_state(%s)", (child,))
    return len(kids)


def _person(conn, by: str, row: dict):
    person = who.who(conn, by, row["tenant_id"])
    if person.staff_id is None:
        raise ValueError("this is not a member of staff")
    home = conn.execute("select tenant_id from staff where id = %s", (person.staff_id,)).fetchone()
    if not home or home["tenant_id"] != row["tenant_id"]:
        raise ValueError("this is not a member of staff")
    return person


def leave_out(conn, key: str, answer: str, also: list[str], why: str, words: str, by: str) -> dict:
    """Leave the question `answer` (an `item_result.id`) is an answer of out of the marks of the assessment `key`, and
    the same item's other boxes named in `also` (their `rid`s; never `ans`), for every child's paper of it.
    `why` is one of format / printing / not_taught / other; `words` (non-blank, at most 200) is the row's reason.
    A box already out writes nothing. Refuses (ValueError, in words) an unknown answer, a key that is not the
    answer's paper's, a question with no number on the page, a box of another item, and an unknown person.
    → {"key", "left_out": [labels written], "children": n}."""
    row = _find(conn, key, answer)
    boxes = [r["rid"] for r in row["responses"]]
    sisters = [r for r in dict.fromkeys(also) if r != row["rid"]]
    if "ans" in sisters or any(r not in boxes for r in sisters):
        raise ValueError("that box is not one of this question's other boxes")
    if why not in WHY:
        raise ValueError("say why: " + ", ".join(WHY))
    words = (words or "").strip()
    if not words or len(words) > 200:
        raise ValueError("give the reason in words, at most 200 letters")
    person = _person(conn, by, row)
    written = []
    for rid in [row["rid"], *sisters]:
        if _out(conn, row, key, rid):
            continue
        label = _label(row, rid)
        history.keep(
            conn,
            row["tenant_id"],
            ("assessment", key, "leave_out"),
            None,
            {
                "slot": row["slot"],
                "rid": rid,
                "template": row["template"],
                "label": label,
                "why": why,
                "item_id": str(row["item_id"]),
            },
            f"staff:{person.staff_id}",
            reason=words,
            staff=person.staff_id,
        )
        written.append(label)
    return {"key": key, "left_out": written, "children": _rebuild(conn, key, row["tenant_id"])}


def put_back(conn, key: str, answer: str, by: str) -> dict:
    """Put the box `answer` is an answer of back into the marks of the assessment `key`, when it is out now: one row,
    op `put_back`, and the same rebuild. → {"key", "put_back": [label] or [], "children": n}."""
    row = _find(conn, key, answer)
    person = _person(conn, by, row)
    back = []
    if _out(conn, row, key, row["rid"]):
        label = _label(row, row["rid"])
        history.keep(
            conn,
            row["tenant_id"],
            ("assessment", key, "put_back"),
            None,
            {"slot": row["slot"], "rid": row["rid"], "template": row["template"], "label": label},
            f"staff:{person.staff_id}",
            staff=person.staff_id,
        )
        back.append(label)
    return {"key": key, "put_back": back, "children": _rebuild(conn, key, row["tenant_id"])}
