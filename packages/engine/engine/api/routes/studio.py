"""The Curriculum Studio over HTTP (ADR 0211). Only wiring: the rules are `engine.curriculum.studio`'s. The website asks
with the engine's key and the signed-in person's email as `actor`."""

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from pydantic import BaseModel

from engine.api.deps import get_conn, get_tenant_id, require_engine_key, studio_staff
from engine.core import db
from engine.curriculum import studio, studio_fix, studio_lesson, studio_run, studio_start, studio_work

keyed = APIRouter(dependencies=[Depends(require_engine_key)])


@keyed.get("/studio/builds")
def builds(actor: str, conn=Depends(get_conn, scope="function"), tenant=Depends(get_tenant_id)) -> dict:
    """Every curriculum being built, each with its ten steps and two gates, each step's latest run and what the build's
    runs cost; the month's Studio spend against the campaign caps. 403 without the `curriculum` right."""
    return studio_run.home(conn, tenant, studio_staff(conn, actor))


@keyed.get("/studio/builds/{build_id}")
def one_build(
    build_id: str, actor: str, conn=Depends(get_conn, scope="function"), tenant=Depends(get_tenant_id)
) -> dict:
    """One curriculum's run: its chain, each step with its outputs per tab. 403 without the `curriculum` right; 404
    for a build the school does not have."""
    studio_staff(conn, actor)
    found = studio.build(conn, tenant, build_id)
    if found is None:
        raise HTTPException(status_code=404, detail="The school has no such curriculum.")
    return {"build": studio_run.progress(conn, tenant, found)}


@keyed.get("/studio/builds/{build_id}/lessons/{code}")
def one_lesson(
    build_id: str,
    code: str,
    actor: str,
    conn=Depends(get_conn, scope="function"),
    tenant=Depends(get_tenant_id),
) -> dict:
    """One lesson of a curriculum (#1396): Engage, Understand, Connect in order, code's checks, the checker's note, its
    objective's questions at each level and its signatures. 403 without the `curriculum` right; 404 for a lesson not of
    this curriculum."""
    sid = studio_staff(conn, actor)
    try:
        return {"lesson": studio_lesson.lesson(conn, tenant, build_id, code, sid)}
    except studio.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no


class Sign(BaseModel):
    actor: str
    build: str
    lesson: str
    version: int
    seen: str | None = None  # the lesson's fingerprint as the page read it: any change since refuses


@keyed.post("/studio/lessons/sign")
def sign_lesson(body: Sign, conn=Depends(get_conn, scope="function"), tenant=Depends(get_tenant_id)) -> dict:
    """One person signs ONE lesson, at the version they read, by ADR 0200's setting: the subject's named signer alone
    (live, pre-educator) while it is on; an educator, then the signer's countersign, once it is off. There is no
    sign-all. 403 for the wrong person, 409 for a lesson changed since, not waiting, or a signature that wrote nothing."""
    sid = studio_staff(conn, body.actor)
    try:
        return {
            "signing": studio_lesson.sign(conn, tenant, body.build, body.lesson, sid, body.version, body.seen)
        }
    except studio.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no


class Fix(BaseModel):
    actor: str
    build: str
    step: str
    kind: str
    key: str
    change: dict


@keyed.post("/studio/fixes")
def fixes(body: Fix, conn=Depends(get_conn, scope="function"), tenant=Depends(get_tenant_id)) -> dict:
    """One person's fix to a step's answer or mapping: the change and its fix-log row, in one transaction."""
    sid = studio_staff(conn, body.actor)
    try:
        fixed = studio_fix.fix(
            conn,
            tenant,
            sid,
            build_id=body.build,
            step=body.step,
            kind=body.kind,
            key=body.key,
            change=body.change,
        )
    except studio.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no
    return {"fix": fixed}


@keyed.get("/studio/builds/{build_id}/steps/{step}/estimate")
def estimate(
    build_id: str,
    step: str,
    actor: str,
    only: list[str] = Query(default=[]),
    conn=Depends(get_conn, scope="function"),
    tenant=Depends(get_tenant_id),
) -> dict:
    """What running one step of a curriculum (or only the rows named) would do and cost, by code, before anything is
    spent."""
    studio_staff(conn, actor)
    try:
        return {"estimate": studio_run.estimate(conn, tenant, build_id, step, only)}
    except studio.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no


class Start(BaseModel):
    actor: str
    build: str
    step: str
    only: list[str] = []


@keyed.post("/studio/runs", status_code=202)
def start(
    body: Start,
    background: BackgroundTasks,
    conn=Depends(get_conn, scope="function"),
    tenant=Depends(get_tenant_id),
) -> dict:
    """Start one step of one curriculum → {run}; the work goes on in the background and the build shows its run."""
    sid = studio_staff(conn, body.actor)
    if body.step in studio_start.ON_START_ONLY:
        raise HTTPException(
            status_code=400, detail="Step 3 runs when a curriculum is started, not on its own yet."
        )
    try:
        run = studio_run.start(tenant, body.build, body.step, sid, body.only)
    except studio.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no
    background.add_task(studio_work.work, tenant, run)
    return {"run": run}


class Actor(BaseModel):
    actor: str


@keyed.post("/studio/runs/{run_id}/pause")
def pause(
    run_id: str, body: Actor, conn=Depends(get_conn, scope="function"), tenant=Depends(get_tenant_id)
) -> dict:
    """Pause a running step: it stops before its next item, keeping what it made. 409 for a run not running."""
    studio_staff(conn, body.actor)
    try:
        studio_run.pause(conn, tenant, run_id)
    except studio.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no
    return {"run": run_id, "state": "paused"}


class Begin(BaseModel):
    actor: str
    subject: str
    grade: str
    source_kind: str
    source_ref: str = ""
    strands: list[str] = []


@keyed.post("/studio/builds", status_code=202)
def begin(
    body: Begin,
    background: BackgroundTasks,
    conn=Depends(get_conn, scope="function"),
    tenant=Depends(get_tenant_id),
) -> dict:
    """Start a curriculum: one build of a subject and grade from a source (a framework in the library or the school's
    own objectives) and the strands chosen → {build, run}. Steps 3 to 5 then run in the background, each its own run,
    and the chain stops at gate 1."""
    sid = studio_staff(conn, body.actor)
    b = {"subject_code": body.subject, "grade": body.grade, "source_kind": body.source_kind,
         "source_ref": body.source_ref, "strands": body.strands}  # fmt: skip
    try:
        studio_start.check_start(conn, tenant, b)
        # the build and its first run in one transaction of their own: a refused run leaves no build behind
        with db.connect() as own:
            with own.transaction():
                build = studio_start.begin(
                    own,
                    tenant,
                    sid,
                    body.subject,
                    body.grade,
                    body.source_kind,
                    body.source_ref,
                    body.strands,
                )
                run = studio_run.start_in(
                    own, tenant, build, "objectives", sid, [], list(studio_start.TO_GATE_1[1:])
                )
            own.commit()
    except studio.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no
    background.add_task(studio_work.work, tenant, run)
    return {"build": build, "run": run}


@keyed.get("/studio/library")
def library(
    actor: str,
    subject: str = "",
    grade: str = "",
    framework: str = "",
    conn=Depends(get_conn, scope="function"),
    tenant=Depends(get_tenant_id),
) -> dict:
    """What Start a curriculum offers, from rows: subjects, grades, the subject's frameworks in the library, the chosen
    framework's strands at the grade's levels and the subject and grade's own objectives."""
    studio_staff(conn, actor)
    return studio_start.library(conn, tenant, subject, grade, framework)


@keyed.get("/studio/start/estimate")
def start_estimate(
    actor: str,
    subject: str,
    grade: str,
    source_kind: str,
    source_ref: str = "",
    strands: list[str] = Query(default=[]),
    conn=Depends(get_conn, scope="function"),
    tenant=Depends(get_tenant_id),
) -> dict:
    """What Start would run (steps 3 to 5) and cost, by code, before the curriculum exists."""
    studio_staff(conn, actor)
    b = {
        "subject_code": subject,
        "grade": grade,
        "source_kind": source_kind,
        "source_ref": source_ref,
        "strands": strands,
    }
    try:
        return {"estimate": studio_start.start_estimate(conn, tenant, b)}
    except studio.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no
