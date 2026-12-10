"""A person's fix to what a Curriculum Studio step made (ADR 0211 item 3): the real row changes as that person's change
and one row joins the fix log (`curriculum_fix`, a ledger), in one transaction. Step 3 rewords an objective; step 4 keeps,
changes, removes or adds a framework link; step 5 moves an objective to another unit. Each change is a typed model; the
log names the version that made the original row (S5)."""

from typing import Any, Literal

from psycopg import sql
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, ValidationError, field_validator, model_validator

from engine.core import db, history
from engine.curriculum import studio_lesson
from engine.curriculum.studio import SIGNED, Refused


def record_fix(
    conn: db.Conn,
    tenant: db.Id,
    *,
    build_id: str,
    step_key: str,
    target_table: str,
    target_key: str,
    kind: str,
    before: Any,
    after: Any,
    by: db.Id,
    prompt_version: str | None = None,
) -> str:
    """Keep one human change to a machine output (ADR 0211 item 3): the step, the row changed (`target_table` and its key:
    an objective's, unit's or lesson's code, a link's `lo/framework/statement`, a question link's id), `kind` answer,
    mapping or prompt, before and after, who (a member of staff), and the prompt version that made the original. Call it
    in the same transaction as the change. The log is append-only; the database refuses an unknown step or build.
    Returns the fix's id."""
    return str(
        db.one(
            conn,
            "insert into curriculum_fix (tenant_id, build_id, step_key, target_table, target_key, kind, before, after,"
            ' prompt_version, "by") values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s) returning id',
            (
                tenant,
                build_id,
                step_key,
                target_table,
                target_key,
                kind,
                Jsonb(before),
                Jsonb(after),
                prompt_version,
                by,
            ),
        )["id"]
    )


def _objective(conn: db.Conn, tenant: db.Id, build: dict, lo: str) -> dict:
    """Objective `lo`, when it is one of the build's (its subject and grade, not retired); refused otherwise."""
    found = conn.execute(
        "select code, title from learning_objective where tenant_id = %s and code = %s and subject_code = %s"
        " and band = %s and not retired",
        (tenant, lo, build["subject_code"], build["grade"]),
    ).fetchone()
    if found is None:
        raise Refused(404, f"{lo} is not an objective of this curriculum.")
    return found


# the table and key of the row changed, before, after, and the version that made the original (None when the row keeps none)
Fixed = tuple[str, str, Any, Any, str | None]


def _reword(conn: db.Conn, tenant: db.Id, build: dict, key: str, change: dict) -> Fixed:
    """Step 3, an answer: objective `key` takes `change["wording"]`."""
    was = _objective(conn, tenant, build, key)
    conn.execute(
        "update learning_objective set title = %s where tenant_id = %s and code = %s",
        (change["wording"], tenant, key),
    )
    # an objective keeps no maker version of its own
    return "learning_objective", key, {"wording": was["title"]}, {"wording": change["wording"]}, None


def _relink(conn: db.Conn, tenant: db.Id, build: dict, key: str, change: dict) -> Fixed:
    """Step 4, a mapping, by `change["action"]`: `keep`, `remove` or `change` link `key` (`lo/framework/statement`; a
    change to `change["statement"]` with `change["fit"]`), or `add` a link from objective `change["lo"]` to
    `change["statement"]` of the build's framework with `change["fit"]`. A link a person makes is the person's."""
    action, maker = change["action"], None
    if action == "add":
        lo, fw, before = _objective(conn, tenant, build, change["lo"])["code"], build["source_ref"], None
        key = f"{lo}/{fw}/{change['statement']}"
    else:
        lo, fw, st = key.split("/", 2)
        _objective(conn, tenant, build, lo)
        # a link a Studio run made names that run (`proposal_id`), and the run the prompt version it asked with
        was = conn.execute(
            "select os.statement_code, os.relation, f.request ->> 'prompt' as maker from objective_statement os"
            " left join flow_run f on f.id = os.proposal_id and f.flow = 'curriculum.studio'"
            " where os.tenant_id = %s and os.lo_code = %s and os.framework_code = %s and os.statement_code = %s",
            (tenant, lo, fw, st),
        ).fetchone()
        if was is None or fw != build["source_ref"]:
            raise Refused(404, f"{key} is not a link of this curriculum.")
        before, maker = {"statement": was["statement_code"], "fit": was["relation"]}, was["maker"]
        if action == "keep":
            return "objective_statement", key, before, before, maker
        conn.execute(
            "delete from objective_statement where tenant_id = %s and lo_code = %s and framework_code = %s"
            " and statement_code = %s",
            (tenant, lo, fw, st),
        )
        if action == "remove":
            return "objective_statement", key, before, None, maker
    conn.execute(
        "insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, source)"
        " values (%s, %s, %s, %s, %s, 'person')",
        (tenant, lo, fw, change["statement"], change["fit"]),
    )
    return "objective_statement", key, before, {"statement": change["statement"], "fit": change["fit"]}, maker


def _unit_open(conn: db.Conn, tenant: db.Id, unit: str | None) -> None:
    """Refused (409) when `unit` is signed or live: its objectives are what was signed."""
    if unit is None:
        return
    u = db.one(
        conn,
        "select u.title, u.status, coalesce(g.name, u.grade) as grade from curriculum_unit u"
        " left join grade g on g.tenant_id = u.tenant_id and g.code = u.grade where u.tenant_id = %s and u.code = %s",
        (tenant, unit),
    )
    if u["status"] in SIGNED:
        raise Refused(
            409, f"{u['grade']} unit '{u['title']}' is {u['status']}; send it back before moving objectives."
        )


def _move(conn: db.Conn, tenant: db.Id, build: dict, key: str, change: dict) -> Fixed:
    """Step 5, a mapping: objective `key` moves to the end of unit `change["unit"]`, one of the build's units. The fix
    is the moved objective's, once, whichever unit it left. Refused into or out of a signed or live unit."""
    _objective(conn, tenant, build, key)
    to = conn.execute(
        "select code from curriculum_unit where tenant_id = %s and code = %s and subject_code = %s and grade = %s",
        (tenant, change["unit"], build["subject_code"], build["grade"]),
    ).fetchone()
    if to is None:
        raise Refused(404, f"{change['unit']} is not a unit of this curriculum.")
    placed = db.one(
        conn,
        "select lo.unit_code, u.made_by from learning_objective lo left join curriculum_unit u"
        " on u.tenant_id = lo.tenant_id and u.code = lo.unit_code where lo.tenant_id = %s and lo.code = %s",
        (tenant, key),
    )
    was = placed["unit_code"]
    _unit_open(conn, tenant, was)
    _unit_open(conn, tenant, to["code"])
    conn.execute(
        "update learning_objective set unit_code = %s, unit_ord = (select coalesce(max(unit_ord), 0) + 1"
        " from learning_objective where tenant_id = %s and unit_code = %s) where tenant_id = %s and code = %s",
        (to["code"], tenant, to["code"], tenant, key),
    )
    # the placing was made by the code that made its unit (`code:units vN`)
    before, after = {"lo": key, "unit": was}, {"lo": key, "unit": to["code"]}
    return "learning_objective", key, before, after, placed["made_by"]


# the lines of a lesson a person may rewrite in place: a part's numbered steps, or one line of its own
_ONE_LINE = ("outcome", "misconception", "response")


def _edit_line(conn: db.Conn, tenant: db.Id, build: dict, key: str, change: dict) -> Fixed:
    """Step 6, an answer: line `change["line"]` (from 1) of part `change["part"]` of lesson `key` (`engage`,
    `understand`, `connect`), or its `outcome`, `misconception` or `response`, takes `change["text"]`. Refused once the
    lesson is signed or live: what was signed is what was read. The original's maker is the lesson's `made_by`."""
    was = studio_lesson.row(
        conn, tenant, build, key, lock=True
    )  # held until the fix is kept: no signature between
    if was["status"] in SIGNED:
        raise Refused(409, f"Lesson {key} is {was['status']}; a signed lesson is not edited.")
    part, text = change["part"], change["text"]
    # the update writes only while the lesson is still as it was read: not signed, not live. A checked lesson goes back
    # to the checker (`draft`, no checker): the signer never signs words the checker did not see (ADR 0195).
    guard = ", status = case when status = 'checked' then 'draft' else status end, checked_by = case when status ="
    guard += " 'checked' then null else checked_by end where tenant_id = %s and code = %s and status = %s"
    if part in _ONE_LINE:
        before, after = {"part": part, "text": was[part]}, {"part": part, "text": text}
        wrote = conn.execute(
            sql.SQL("update lesson set {c} = %s, updated_at = now()" + guard).format(c=sql.Identifier(part)),
            (text, tenant, key, was["status"]),
        ).rowcount
    else:
        steps = list(was[part]["steps"])
        line = change["line"]
        if line is None:
            raise Refused(400, f"Say which line of {part.capitalize()} to change (1 to {len(steps)}).")
        if not 1 <= line <= len(steps):
            raise Refused(
                400, f"{part.capitalize()} of lesson {key} has no line {line} (it has 1 to {len(steps)})."
            )
        before, after = (
            {"part": part, "line": line, "text": steps[line - 1]},
            {"part": part, "line": line, "text": text},
        )
        steps[line - 1] = text
        wrote = conn.execute(
            sql.SQL(
                "update lesson set {c} = jsonb_set({c}, '{{steps}}', %s), updated_at = now()" + guard
            ).format(c=sql.Identifier(part)),
            (Jsonb(steps), tenant, key, was["status"]),
        ).rowcount
    if wrote != 1:
        raise Refused(409, f"Lesson {key} changed while you edited it; read it again.")
    return "lesson", key, before, after, was["made_by"]


class _Change(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Reword(_Change):
    """Step 3, an answer: the objective's new wording."""

    wording: str

    @field_validator("wording")
    @classmethod
    def _said(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("a new wording is needed")
        return v.strip()


class Relink(_Change):
    """Step 4, a mapping: keep, remove or change a link (to `statement` with `fit`), or add one from objective `lo`."""

    action: Literal["keep", "remove", "change", "add"]
    lo: str | None = None
    statement: str | None = None
    fit: Literal["meets", "partly_meets", "extends"] | None = None

    @model_validator(mode="after")
    def _whole(self) -> "Relink":
        if self.action in ("change", "add") and not (self.statement and self.fit):
            raise ValueError("a statement and a fit are needed")
        if self.action == "add" and not self.lo:
            raise ValueError("an objective is needed")
        return self


class Move(_Change):
    """Step 5, a mapping: the unit the objective moves to."""

    unit: str


class Line(_Change):
    """Step 6, an answer: one line of a lesson rewritten: a step of a part (`line` from 1), or its outcome, mistake or
    what to say back."""

    part: Literal["engage", "understand", "connect", "outcome", "misconception", "response"]
    line: int | None = None
    text: str

    @field_validator("text")
    @classmethod
    def _said(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("the line's new words are needed")
        return v.strip()


_FIXES = {
    ("objectives", "answer"): (Reword, _reword),
    ("link", "mapping"): (Relink, _relink),
    ("units", "mapping"): (Move, _move),
    ("lessons", "answer"): (Line, _edit_line),
}


def _why(e: ValidationError) -> str:
    """A change's faults in words: a field's name and what is wrong with it."""
    return "; ".join(
        (f"{'.'.join(map(str, x['loc']))}: " if x["loc"] else "") + x["msg"].removeprefix("Value error, ")
        for x in e.errors()
    )


def fix(
    conn: db.Conn, tenant: db.Id, by: db.Id, *, build_id: str, step: str, kind: str, key: str, change: dict
) -> str:
    """One person's fix to what a step made, in the caller's transaction: the real row changes as that person's change
    (kept in `change_log` where the table keeps history) and one row joins the fix log. Returns the fix's id.
    Step 3, an answer: `key` an objective's code, `change` {"wording"}. Step 4, a mapping: `key` a link's
    `lo/framework/statement`, `change` {"action": "remove"}."""
    history.by(conn, f"staff:{by}", "a fix in the Curriculum Studio")
    the_build = conn.execute(
        "select subject_code, grade, source_ref from curriculum_build where tenant_id = %s and id::text = %s",
        (tenant, build_id),
    ).fetchone()
    if the_build is None:
        raise Refused(404, "The school has no such curriculum.")
    if (step, kind) not in _FIXES:
        raise Refused(400, f"Step {step} takes no {kind} fix here.")
    shape, make = _FIXES[(step, kind)]
    try:
        change = shape.model_validate(change).model_dump()
    except ValidationError as e:
        raise Refused(400, f"This {kind} fix is not complete: {_why(e)}.") from e
    table, key, before, after, maker = make(conn, tenant, the_build, key, change)
    return record_fix(
        conn,
        tenant,
        build_id=build_id,
        step_key=step,
        target_table=table,
        target_key=key,
        kind=kind,
        before=before,
        after=after,
        by=by,
        prompt_version=maker,
    )
