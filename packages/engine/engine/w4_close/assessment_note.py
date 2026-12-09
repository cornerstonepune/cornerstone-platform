"""The assessment note (ADR 0182): a parent's note on one child's assessment, in three bulleted parts, written by a model
from that assessment's facts alone and held to them as the parent report's words are (`parent_report.py`,
`parent_check.py`); edited or rewritten on an educator's ask, kept as a new `parent_note` row naming its assessment,
approved one by one or all at once.

Code computes every fact (`facts`): per question type the answers right over answered and a verdict from the seeded
thresholds, each named mistake with the child's own example. The model gets the facts and never the child's name.
A note or a rewrite that says what the facts do not is never kept. Nothing here sends anything to a parent.
"""

import json
import re

from engine.adapters import llm
from engine.core import db, mistake_names, settings, weeks
from engine.w2_print import focus_paper
from engine.w3_read import naming
from engine.w4_close import parent_check, parent_facts, parent_report

PURPOSE = "assessment_note"
REWRITE = "assessment_note_rewrite"
FLOW = "assessment_note_write"
THRESHOLDS = ("report.strong_share", "report.not_yet_share", "state.repeat_min")
PARTS = ("where_now", "effort_next", "at_home")
# what the school never says of a child, on top of the parent report's list (ADR 0182 item 4)
NOT_SAID = re.compile(r"\b(good|bad) at\b|\blacks?\b|\bthis week\b", re.IGNORECASE)

ANSWERS = """
select r.id as result, r.rid, r.status, r.misconception_codes, r.named_mistakes, i.template, i.item_key, i.fmt, i.stem, i.spec,
       i.skill_codes, i.rung_code, i.difficulty, result_response(i.responses, r.rid) as response,
       coalesce((select rc.human_read from read_correction rc where rc.item_result_id = r.id
                  order by rc.created_at desc limit 1), r.raw_read::jsonb ->> 'child_answer', '') as wrote
from item_result r
join capture c on c.id = r.capture_id and c.superseded_by is null
join paper_assessment pa on pa.sheet_instance_id = c.sheet_instance_id
join item i on i.id = r.item_id
where pa.child_id = %s and pa.assessment_key = %s and r.state = 'confirmed'
  and r.status in ('correct', 'wrong', 'blank')
  and not exists (select 1 from answer_left_out x where x.item_result_id = r.id)
order by i.item_key, r.rid
"""

WORDS = "select code, words from question_type where tenant_id = (select id from tenant where slug = %s)"


def facts(conn, child_id, key):
    """Everything the note may say about this assessment, computed; None when the child has no signed-off answer in it."""
    rows = conn.execute(ANSWERS, (child_id, key)).fetchall()
    if not rows:
        return None
    strong, not_yet, repeat = (settings.required(conn, k) for k in THRESHOLDS)
    words = {r["code"]: r["words"] for r in conn.execute(WORDS, (db.tenant_slug(),))}
    name_of, what_of, hint_of = (
        mistake_names.names(conn),
        mistake_names.names(conn, "description"),
        mistake_names.names(conn, "repair_hint"),
    )
    parts: dict[str, dict] = {}
    found: dict[str, dict] = {}
    for r in rows:
        p = parts.setdefault(
            r["template"], {"id": r["template"], "words": words.get(r["template"]) or r["template"]}
        )
        p["answered"] = p.get("answered", 0) + 1
        p["right"] = p.get("right", 0) + (r["status"] == "correct")
        if r["status"] != "wrong":
            continue
        # a person's naming, else the marking's first mistake; a person's NONE (a slip) leaves no cause named
        wrote = r["wrote"].strip()
        said = ((r["named_mistakes"] or {}).get(wrote) or {}).get("code")
        machine = next(iter(r["misconception_codes"] or []), None)
        code = None if said == naming.mistake_guess.NONE else said or machine
        if not code:
            continue
        op, skill = (r["spec"] or {}).get("op"), next(iter(r["skill_codes"] or []), None)
        m = found.setdefault(
            code,
            {
                "id": code,
                "name": name_of(code, op=op, skill=skill),
                "what_happens": what_of(code, op=op, skill=skill),
                "in_class": hint_of(code, op=op, skill=skill),
                "times": 0,
                "example": {
                    "question": focus_paper.question_text(r).strip(),
                    "wrote": r["wrote"],
                    "answer": (r["response"] or {}).get("answer"),
                },
            },
        )
        m["times"] += 1
    for p in parts.values():
        share = p["right"] / p["answered"]
        p["verdict"] = (
            "got_it" if share >= strong else "keep_practising" if share < not_yet else "getting_there"
        )
    first = rows[0]
    # the item's own skill (the paper's first item names it), in this school's skills only, the same one every time
    skill = conn.execute(
        "select s.name, l.looks_like from skill s join tenant t on t.id = s.tenant_id and t.slug = %s"
        " left join skill_level l on l.tenant_id = s.tenant_id and l.skill_code = s.code and l.difficulty = %s"
        " where s.rung_code = %s order by (s.code = any(%s)) desc, s.code limit 1",
        (db.tenant_slug(), first["difficulty"], first["rung_code"], list(first["skill_codes"] or [])),
    ).fetchone()
    return {
        "grade": parent_facts.grade_name(conn, child_id),
        "skill": skill and skill["name"],
        "level_looks_like": skill and skill["looks_like"],
        "parts": list(parts.values()),
        "mistakes": sorted(
            ({**m, "pattern": m["times"] >= repeat} for m in found.values()),
            key=lambda m: (-m["times"], m["id"]),
        ),
        "strong": [p["id"] for p in parts.values() if p["verdict"] == "got_it"],
    }


def rules(conn, version=None):
    """→ (each part's (fewest, most) bullets, the school's subject words): the bullet limits are the prompt row's own
    schema, so a version that allows two at home is held to two; the words let "Maths" be written."""
    # the version asked for, else the active one, else the newest (a prompt not yet made active still has its schema)
    row = conn.execute(
        "select json_schema from prompt where tenant_id = (select id from tenant where slug = %s)"
        " and purpose = %s and subject is null"
        " order by (version = %s::int) desc nulls last, active desc, version desc limit 1",
        (db.tenant_slug(), PURPOSE, version),
    ).fetchone()
    props = row["json_schema"]["properties"] if row else {}
    return (
        {k: (props[k].get("minItems", 1), props[k].get("maxItems")) for k in props if k in PARTS},
        parent_check.subject_words(conn),
    )


def check(f, d, held_to=None):
    """What the bullets say that the facts do not, or that the school does not say; [] when nothing. `held_to` is
    `rules(conn)`: without it the bullets' count and the subject words go unchecked (a bare test of the words)."""
    return parent_check.check_bullets(f, d, PARTS, held_to or ({}, ()), NOT_SAID)


def _asked(conn, ask, purpose, variables, version=None):
    """→ (answer, meta, problems): the model's answer; a draft over its schema is a rule broken, sent back like any."""
    meta = {}
    try:
        return ask(conn, purpose, variables, meta=meta, version=version), meta, []
    except llm.LLMError as e:
        if "failed its schema" not in str(e):
            raise
        return None, meta, [str(e)]


def draft(conn, child_id, key, ask=None, version=None):
    """→ {"facts", "draft", "problems", "prompt_id", "attempts"}, three tries, each sent back with what it broke;
    None when the child has nothing signed off in the assessment."""
    ask = ask or llm.generate
    f = facts(conn, child_id, key)
    if f is None:
        return None
    fix, held_to = "", rules(conn, version)
    for attempt in (1, 2, 3):
        out, meta, problems = _asked(
            conn, ask, PURPOSE, {"grade": f["grade"], "facts": f, "fix": fix}, version
        )
        problems = problems or check(f, out, held_to)
        if not problems:
            break
        fix = parent_report.sent_back(problems)
    return {
        "facts": f,
        "draft": out,
        "problems": problems,
        "prompt_id": meta.get("prompt_id"),
        "attempts": attempt,
    }


def _insert(conn, child_id, key, week, body, version):
    return conn.execute(
        # the clock's own time, not the transaction's: a newer version is newer even inside one transaction
        "insert into parent_note (tenant_id, child_id, week, body, prompt_version, assessment_key, created_at)"
        " select t.id, %s, %s, %s, %s, %s, clock_timestamp() from tenant t where t.slug = %s"
        " returning id, created_at",
        (child_id, week, json.dumps(body), version, key, db.tenant_slug()),
    ).fetchone()


def keep(conn, child_id, key, got):
    """A note that holds to its facts, kept for an educator to approve."""
    if got["problems"]:
        raise ValueError("a note that breaks its facts is never kept: " + "; ".join(got["problems"]))
    version = conn.execute("select version from prompt where id = %s", (got["prompt_id"],)).fetchone()
    return _insert(
        conn,
        child_id,
        key,
        weeks.day(settings.school_today(conn)),
        {"facts": got["facts"], "draft": got["draft"]},
        version and version["version"],
    )


def latest(conn, child_id, key):
    """→ {"note": the child's newest note of this assessment or None, "facts": the facts a note written now rests on}.
    `out_of_date`: the answers it rests on have changed since it was written."""
    row = conn.execute(
        "select id, week, body, prompt_version, approved_by, created_at, updated_at from parent_note"
        " where child_id = %s and assessment_key = %s order by created_at desc limit 1",
        (child_id, key),
    ).fetchone()
    now = facts(conn, child_id, key)
    if not row:
        return {"note": None, "facts": now}
    body = json.loads(row["body"])
    return {
        "note": {
            "id": str(row["id"]),
            "week": weeks.label(row["week"]),
            "words": body["draft"],
            "prompt_version": row["prompt_version"],
            "approved_by": row["approved_by"],
            "approved_at": row["approved_by"] and row["updated_at"].isoformat(),
            "written_at": row["created_at"].isoformat(),
            "edited_by": body.get("edited_by"),
            "out_of_date": json.loads(json.dumps(now, default=str)) != body["facts"],
        },
        "facts": now,
    }


def _open(conn, child_id, key, note_id):
    """The newest note, still true of its answers and not yet approved → (its row, its facts); LookupError otherwise:
    a page left open is not refreshed when a newer note is written or answers change."""
    got = latest(conn, child_id, key)["note"]
    if not got or got["id"] != str(note_id):
        raise LookupError("a newer note has replaced this one; read that one")
    if got["out_of_date"]:
        raise LookupError("this note is out of date: what it rests on has changed since; write it again")
    if got["approved_by"]:
        raise LookupError("this note is approved: no change to it")
    row = conn.execute(
        "select body, week, prompt_version from parent_note where id::text = %s", (note_id,)
    ).fetchone()
    return row, json.loads(row["body"])


def _keep_words(conn, child_id, key, row, body, words, by):
    f = body["facts"]
    problems = check(f, words, rules(conn, row["prompt_version"]))
    if problems:
        return {"problems": problems}
    new = _insert(
        conn, child_id, key, row["week"], {"facts": f, "draft": words, "edited_by": by}, row["prompt_version"]
    )
    return {"problems": [], "id": str(new["id"])}


def edit(conn, child_id, key, note_id, words, by):
    """An educator's own words for a note not yet approved, held to the facts the model's were; kept as a new version
    only when nothing is broken → {"problems"}."""
    if not by:
        raise ValueError("an edit names the educator making it")
    row, body = _open(conn, child_id, key, note_id)
    return _keep_words(conn, child_id, key, row, body, {k: words.get(k) for k in PARTS}, by)


def rewrite(conn, child_id, key, note_id, part, ask_text, by, ask=None, version=None):
    """The model rewrites one part as the educator asked, the whole note held to the facts; a rewrite that breaks them is
    refused with why and nothing is kept → {"problems"}."""
    if not by:
        raise ValueError("a rewrite names the educator asking for it")
    if part not in PARTS:
        raise ValueError(f"a note has no part {part!r}: one of {', '.join(PARTS)}")
    ask = ask or llm.generate
    row, body = _open(conn, child_id, key, note_id)
    f, fix = body["facts"], ""
    held_to = rules(conn, row["prompt_version"])
    for _ in (1, 2):
        out, _meta, problems = _asked(
            conn,
            ask,
            REWRITE,
            {"facts": f, "part": part, "current": body["draft"][part], "ask": ask_text, "fix": fix},
            version,
        )
        if not problems:
            if out is None:
                raise LookupError("the model gave no answer for this part")
            words = {**body["draft"], part: out["bullets"]}
            problems = check(f, words, held_to)
        if not problems:
            return _keep_words(conn, child_id, key, row, body, words, by)
        fix = parent_report.sent_back(problems)
    return {"problems": problems}


def approve(conn, child_id, key, note_id, by):
    """An educator approves the note, by name, once; what they approved is what a parent will see."""
    if not by:
        raise ValueError("an approval names the educator giving it")
    _open(conn, child_id, key, note_id)
    row = conn.execute(
        "update parent_note set approved_by = %s where id::text = %s and approved_by is null returning id",
        (by, note_id),
    ).fetchone()
    if not row:
        raise LookupError("no note waiting for approval with that id")
    return row


def approve_all(conn, key, by):
    """Every child's newest note of the assessment that is unapproved and still true of its answers, approved in the
    educator's name → how many. A note out of date is written again, never approved."""
    if not by:
        raise ValueError("an approval names the educator giving it")
    n = 0
    for r in conn.execute(
        "select distinct on (child_id) id, child_id, approved_by from parent_note where assessment_key = %s"
        " order by child_id, created_at desc",
        (key,),
    ).fetchall():
        if r["approved_by"] or latest(conn, r["child_id"], key)["note"]["out_of_date"]:
            continue
        n += bool(
            conn.execute(
                "update parent_note set approved_by = %s where id = %s and approved_by is null returning id",
                (by, r["id"]),
            ).fetchone()
        )
    return n


def start(trigger):
    """The run a page watches while notes are written, committed on its own connection before the writing starts."""
    with db.connect() as conn:
        return str(
            db.one(
                conn,
                "insert into flow_run (tenant_id, flow, trigger) select id, %s, %s from tenant where slug = %s"
                " returning id",
                (FLOW, trigger, db.tenant_slug()),
            )["id"]
        )


def _write_one(conn, child_id, key):
    """Draft, hold and keep one child's note → why not, or None."""
    got = draft(conn, child_id, key)
    if got is None:
        return "no answer of this child's has been signed off in this assessment"
    if got["problems"]:
        return "not kept, it still said what its facts do not: " + "; ".join(got["problems"])
    keep(conn, child_id, key, got)


def _finish(conn, run_id, why):
    conn.execute(
        "update flow_run set status = %s, error = %s, finished_at = now(), updated_at = now() where id = %s",
        ("error" if why else "ok", (why or None) and why[:2000], run_id),
    )
    conn.commit()


def write(run_id, child_id, key):
    """One child's note, one at a time with every other written report (`parent_report.WRITING`)."""
    with parent_report.WRITING, db.connect() as conn:
        try:
            why = _write_one(conn, child_id, key)
        except Exception as e:  # the run says why; the request that started it has already answered
            conn.rollback()
            why = f"{type(e).__name__}: {e}"
        _finish(conn, run_id, why)


def write_class(run_id, key):
    """A note for every child of the assessment who has none or whose note is out of date, one after another: each
    waits its turn before it holds a connection, as `write` does."""
    with db.connect() as conn:
        kids = [
            r["child_id"]
            for r in conn.execute(
                "select distinct child_id from paper_assessment where assessment_key = %s", (key,)
            ).fetchall()
        ]
    whys = []
    for child_id in kids:
        with parent_report.WRITING, db.connect() as conn:
            try:
                got = latest(conn, child_id, key)
                if got["facts"] is None or (got["note"] and not got["note"]["out_of_date"]):
                    continue
                why = _write_one(conn, child_id, key)
                conn.commit()
            except Exception as e:
                conn.rollback()
                why = f"{type(e).__name__}: {e}"
        if why:
            whys.append(f"{str(child_id)[:8]}: {why}")
    with db.connect() as conn:
        _finish(conn, run_id, "; ".join(whys))
