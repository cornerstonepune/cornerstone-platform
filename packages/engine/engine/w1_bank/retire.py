"""An educator stops a kind of question at a level, or across a skill, and can start it again (goals/gen_retire_a_kind.yaml).
Nimish, 2026-10-26: "the educator also, today, does not want certain types of questions. They should be able to delete
those kinds of questions from the bank itself."

Answers already given to a question must stay readable (rule 4), so a stop deletes nothing. It stands on the level's
own row for the kind (`skill_level_question_type.stopped_at`, `stopped_by`; the view `kind_stopped`), which the bank's
links keep while it stands, and `drawable_item` leaves the kind out at that level: no new paper draws it, and every past
paper keeps its questions and their meaning. An approved paper not yet given that holds one goes back for approval,
never changed silently, and is named. The level's approval is withdrawn, as any edit of it does. A restart clears it.
Each stop and restart, with the papers it sent back, is a row of the one history log (CP-27 3C). `touches` says what a
stop would touch before anything is written. A stop never waits for a copy whose scan is being read: it is refused, and
the reading goes on (ADR 0135).
"""

from typing import Any

from psycopg.errors import LockNotAvailable

from engine.core import db, history, settings
from engine.w1_bank import english_edit
from engine.w2_print import hold

# The papers a stop touches: of these questions, not void
_PAPERS = (
    "from sheet_instance si join sheet_template t on t.id = si.sheet_template_id"
    " where si.print_status <> 'void' and t.item_ids && %(items)s::uuid[]"
)
# Of those, the ones approved and not yet given: this week's or later, no word that it was given or its print opened,
# nothing read from it
_NOT_GIVEN = (
    " and si.approved_by is not null and si.print_status in ('printed', 'with_teacher')"
    f" and coalesce(si.week, t.week) >= date_trunc('week', now() at time zone {settings.ZONE_SQL})::date"
    " and not exists (select 1 from capture k where k.sheet_instance_id = si.id)"
    " and not exists (select 1 from flow_run f where f.flow in ('given', 'printed') and f.request -> 'qrs' ? si.qr_code)"
)


def _tenant(conn: db.Conn) -> db.Id:
    return db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]


def _levels(conn: db.Conn, code: str, kind: str, level: str | None) -> list[str]:
    """The levels of `code` that ask `kind`, in the school's order: `level` alone, or every one."""
    return [
        r["difficulty"]
        for r in conn.execute(
            "select x.difficulty from skill_level_question_type x"
            " join difficulty d on d.tenant_id = x.tenant_id and d.code = x.difficulty"
            " where x.skill_code = %s and x.question_type = %s and (%s::text is null or x.difficulty = %s)"
            "   and x.removed_at is null"
            " order by d.ord",
            (code, kind, level, level),
        )
    ]


def _stopped(conn: db.Conn, code: str, level: str) -> set[str]:
    return {
        r["question_type"]
        for r in conn.execute(
            "select question_type from kind_stopped where skill_code = %s and difficulty = %s", (code, level)
        )
    }


def _items(conn: db.Conn, code: str, kind: str, levels: list[str]) -> list[db.Id]:
    """The questions of `kind` in the bank at these levels (retired ones too: a past paper may hold them)."""
    return [
        r["id"]
        for r in conn.execute(
            "select id from item where skill_set_code = %s and difficulty = any(%s)"
            " and question_type_of(fmt, template) = %s",
            (code, levels, kind),
        )
    ]


def _not_given(conn: db.Conn, items: list[db.Id]) -> list[str]:
    return [
        r["qr_code"]
        for r in conn.execute(
            f"select si.qr_code {_PAPERS}{_NOT_GIVEN} order by si.qr_code", {"items": items}
        )
    ]


def touches(conn: db.Conn, code: str, kind: str, level: str | None = None) -> dict[str, Any]:
    """What stopping `kind` would touch, writing nothing: {levels, questions (in use in the bank), papers (past, not
    void, holding one), withdraw (the codes of the approved papers not yet given that would go back for approval)}."""
    levels = [x for x in _levels(conn, code, kind, level) if kind not in _stopped(conn, code, x)]
    items = _items(conn, code, kind, levels)
    active = db.one(
        conn, "select count(*) as n from item where id = any(%s::uuid[]) and status = 'active'", (items,)
    )["n"]
    papers = db.one(conn, f"select count(distinct si.id) as n {_PAPERS}", {"items": items})["n"]
    return {"levels": levels, "questions": active, "papers": papers, "withdraw": _not_given(conn, items)}


def _held(conn: db.Conn, code: str, kind: str, said: dict[str, Any]) -> tuple[list[str], str]:
    """The copies a stop sends back, held to the end of the transaction, and why it is refused instead ("" when not)."""
    try:
        with conn.transaction():  # a savepoint: the request goes on after a wait given up
            hold.to_change(conn, said["withdraw"])
    except LockNotAvailable:
        return [], "Papers that hold it are being made or changed now: try again in a few minutes."
    busy = hold.in_use(conn, said["withdraw"])
    # as they now stand, read once the rows are held: not one given, printed, replaced or read while this waited
    now = _not_given(conn, _items(conn, code, kind, said["levels"]))
    if late := sorted(set(now) - set(said["withdraw"])):
        return [], f"{', '.join(late)}: approved at the same moment. Read the page again."
    if busy := sorted(set(busy) & set(now)):
        return [], f"{', '.join(busy)}: {hold.IN_USE}"
    return now, ""


def stop(conn: db.Conn, code: str, kind: str, by: str, level: str | None = None) -> dict[str, Any]:
    """`by` stops `kind` at `level`, or at every level of `code` that asks it. {stopped, why, levels, questions, papers,
    withdrawn}: refused in words, with nothing written, for no person, a kind not asked there, one already stopped,
    a level left with no kind in use, or a copy to send back that is in use or was approved meanwhile."""

    def refuse(why: str) -> dict[str, Any]:
        return {"stopped": False, "why": why, "levels": [], "questions": 0, "papers": 0, "withdrawn": []}

    if not by.strip():
        return refuse("Say who stops it.")
    conn.execute("select pg_advisory_xact_lock(hashtext(%s))", (f"kind_stop {code}",))
    if not _levels(conn, code, kind, level):
        return refuse("This skill does not ask that kind of question" + (f" at {level}." if level else "."))
    said = touches(conn, code, kind, level)
    if not said["levels"]:
        return refuse("That kind is already stopped there.")
    for x in said["levels"]:
        if not set(english_edit.level_kinds(conn, code, x)) - _stopped(conn, code, x) - {kind}:
            return refuse(
                f"A level keeps at least one kind of question in use; {x} has no other. Add one first."
            )
    now, why = _held(conn, code, kind, said)
    if why:
        return refuse(why)
    tenant, withdrawn = _tenant(conn), []
    for x in said["levels"]:
        back = [q for q in _not_given(conn, _items(conn, code, kind, [x])) if q in now]  # only those held
        conn.execute(
            "update sheet_instance set print_status = 'new', printed_at = null, approved_by = null,"
            " approved_at = null, updated_at = now() where qr_code = any(%s)",
            (back,),
        )
        _row(conn, tenant, code, x, kind, True, by, back)
        english_edit.withdraw(conn, code, x)
        withdrawn += back
    return {
        "stopped": True,
        "why": "",
        **{k: said[k] for k in ("levels", "questions", "papers")},
        "withdrawn": withdrawn,
    }


def start(conn: db.Conn, code: str, kind: str, by: str, level: str | None = None) -> dict[str, Any]:
    """`by` starts `kind` again where it was stopped: at `level`, or at every level of `code`. {started, why, levels}."""
    if not by.strip():
        return {"started": False, "why": "Say who starts it again.", "levels": []}
    conn.execute("select pg_advisory_xact_lock(hashtext(%s))", (f"kind_stop {code}",))
    levels = [x for x in _levels(conn, code, kind, level) if kind in _stopped(conn, code, x)]
    if not levels:
        return {"started": False, "why": "That kind is not stopped there.", "levels": []}
    tenant = _tenant(conn)
    for x in levels:
        _row(conn, tenant, code, x, kind, False, by, [])
        english_edit.withdraw(conn, code, x)
    return {"started": True, "why": "", "levels": levels}


def _row(conn, tenant, code, level, kind, stopped, by, withdrawn) -> None:
    """The kind stopped (or started again) at the level, on its own row; the change and the papers it sent back kept."""
    conn.execute(
        "update skill_level_question_type set stopped_at = case when %(stop)s then clock_timestamp() end,"
        " stopped_by = case when %(stop)s then %(by)s end"
        " where tenant_id = %(t)s and skill_code = %(code)s and difficulty = %(level)s and question_type = %(kind)s",
        {"stop": stopped, "by": by.strip(), "t": tenant, "code": code, "level": level, "kind": kind},
    )
    history.keep(
        conn,
        tenant,
        ("skill_level_question_type", f"{code} {level} {kind}", "stop_kind" if stopped else "start_kind"),
        None,
        {"stopped": stopped, "withdrawn": withdrawn},
        by.strip(),
    )
