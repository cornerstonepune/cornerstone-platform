"""Attendance (CP-42): the school's report loaded, and a child's or a class's days read. Wiring only: the rules are
`core/attendance.py`'s. A name in the report is matched inside the engine and never kept, logged or answered."""

import base64
import binascii
import datetime as dt
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from engine.api.deps import get_conn, require_engine_key
from engine.core import attendance
from engine.w2_print import educator_gate
from engine.w3_read import k2_picture_reads, voice_intake, voice_store

keyed = APIRouter(dependencies=[Depends(require_engine_key)])


class Load(BaseModel):
    actor: str
    rows: list[dict[str, Any]]  # name, date, program, total_hours, hours, in, out, absent, leave


class Import(BaseModel):
    actor: str
    file: str  # the school's attendance export, an .xlsx, base64
    dry_run: bool = True


class OverviewAsk(BaseModel):
    actor: str
    start: dt.date
    end: dt.date
    class_id: str | None = None
    class_ids: list[str] | None = (
        None  # the classes the website says the person teaches (its roll, `staff.classes`)
    )


class ChildAsk(BaseModel):
    actor: str
    class_id: str
    roll_no: str
    start: dt.date
    end: dt.date


class ClassAsk(BaseModel):
    actor: str
    class_id: str
    start: dt.date
    end: dt.date
    by: Literal["week", "month"] = "week"


def _fail(no: voice_store.Refused) -> HTTPException:
    return HTTPException(status_code=getattr(no, "status", 403), detail=str(no))


def _range(a: dt.date, b: dt.date) -> None:
    if b < a or (b - a).days > 400:
        raise HTTPException(status_code=422, detail="Give a start and an end, at most 400 days apart.")


@keyed.post("/attendance/load")
def load(body: Load, conn=Depends(get_conn, scope="function")):
    """Coordinators only. The same report twice leaves the same rows; rows not loaded come back by number and program."""
    try:
        staff = voice_intake.staff_of(conn, body.actor)
    except voice_store.Refused as no:
        raise _fail(no) from no
    if not educator_gate.sees_all(conn, staff):
        raise HTTPException(status_code=403, detail="Attendance is loaded by the coordinators.")
    return attendance.load(conn, body.rows, actor=body.actor)


@keyed.post("/attendance/child")
def child(body: ChildAsk, conn=Depends(get_conn, scope="function")):
    _range(body.start, body.end)
    try:
        where = k2_picture_reads._allowed(conn, body.actor, body.class_id)
        here = conn.execute(
            "select child_id from enrolment where class_id = %s and roll_no = %s and from_date <= %s"
            " and (to_date is null or to_date >= %s)",
            (where["class"], body.roll_no, body.end, body.end),
        ).fetchone()
        if here is None:
            raise voice_store.Refused("There is no such Sr. No. in this class.", 404)
    except voice_store.Refused as no:
        raise _fail(no) from no
    return attendance.child(conn, str(here["child_id"]), body.start, body.end)


@keyed.post("/attendance/class")
def klass(body: ClassAsk, conn=Depends(get_conn, scope="function")):
    _range(body.start, body.end)
    try:
        where = k2_picture_reads._allowed(conn, body.actor, body.class_id)
    except voice_store.Refused as no:
        raise _fail(no) from no
    return attendance.klass(conn, where["class"], body.start, body.end, body.by)


@keyed.post("/attendance/import")
def import_report(body: Import, conn=Depends(get_conn, scope="function")):
    """Coordinators only (ADR 0190). The school's .xlsx export, a dry run unless `dry_run` is false: the same answer
    either way (rows, children, days, programs, rows not loaded by number), and a dry run writes nothing."""
    try:
        staff = voice_intake.staff_of(conn, body.actor)
    except voice_store.Refused as no:
        raise _fail(no) from no
    if not educator_gate.sees_all(conn, staff):
        raise HTTPException(status_code=403, detail="Attendance is loaded by the coordinators.")
    try:
        rows = attendance.read_xlsx(base64.b64decode(body.file, validate=True))
    except (ValueError, binascii.Error) as err:
        raise HTTPException(status_code=422, detail=f"This file cannot be read: {err}") from err
    return attendance.load(conn, rows, dry_run=body.dry_run, actor=body.actor)


@keyed.post("/attendance/overview")
def overview(body: OverviewAsk, conn=Depends(get_conn, scope="function")):
    """The Attendance page's numbers: every class for a coordinator, else the classes the person holds a grant on today (the website's list may narrow them, never widen)."""
    _range(body.start, body.end)
    try:
        staff = voice_intake.staff_of(conn, body.actor)
    except voice_store.Refused as no:
        raise _fail(no) from no
    today = educator_gate.school_today(conn)
    if educator_gate.sees_all(conn, staff):
        mine = body.class_ids
    else:  # the classes she holds a grant on today; the website's list can only narrow it, never widen it
        held = [  # the rule `_allowed` applies to one class: an open grant on it today, in any role
            r["id"]
            for r in conn.execute(
                "select distinct g.school_class_id::text as id from staff_role_grant g where g.staff_id = %s"
                " and g.school_class_id is not null and g.valid_from <= %s and (g.valid_to is null or g.valid_to >= %s)",
                (staff, today, today),
            ).fetchall()
        ]
        mine = held if body.class_ids is None else [c for c in body.class_ids if c in held]
    if body.class_id:
        if mine is not None and body.class_id not in mine:
            raise HTTPException(status_code=403, detail="This class is not yours.")
        mine = [body.class_id]
    return attendance.overview(conn, body.start, body.end, mine, today)
