"""The engine as a service (ADR 0008): n8n's entire vocabulary from `ARCHITECTURE.md` §5, the
part of it built so far. Every route below `require_engine_key` is thin — it fills a request
model, runs it through `run_idempotent`, and shapes the result. No route contains a decision;
every decision is the function it calls, which is also what the CLI calls, which is also what the
tests in `tests/` already cover. This file only wires."""

import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from psycopg.errors import DeadlockDetected, LockNotAvailable

from engine.api import ticker
from engine.api.idempotency import InProgress
from engine.api.request_log import RequestLog
from engine.api.routes import (
    admissions,
    approve,
    assessment_note,
    attendance,
    bank,
    bulk,
    capture,
    card,
    children,
    curriculum,
    curriculum_edit,
    desk,
    feedback,
    fees,
    focus,
    gold,
    graph,
    k2,
    lesson,
    levels,
    library,
    maker,
    materials,
    materials_items,
    materials_school,
    money_claims,
    money_queue,
    money_rules,
    notices,
    offers,
    page,
    paper_edit,
    parent,
    plan,
    reports,
    runs,
    samples,
    staff,
    stock,
    studio,
    timetable,
    timetable_build,
    timetable_hand,
    timetable_pattern,
    timetable_picker,
    timetable_rules,
    timetable_solve,
    upload,
    voice,
    week,
    work,
    work_ask,
)
from engine.checks import pulse
from engine.core.settings import MissingSetting
from engine.core.weeks import NotAWeek


@asynccontextmanager
async def lifespan(app: FastAPI):
    # a run going when the engine stopped ran in the process that stopped: say so on it. Not in the standby a deploy
    # starts beside a serving engine (deploy/switch.sh): a run going then is that engine's, and still going.
    if not os.getenv("ENGINE_STANDBY"):
        try:
            runs.orphaned()
        except Exception:  # no database at start (tests, a first boot): nothing was running
            pass
    stop_ticker = (
        ticker.start_ticker()
    )  # ADR 0233 item 8: the parent tickets' escalation tick, not in a standby
    stop_pulse = pulse.start()  # live's pulse once a minute for the health page (checks/pulse.py)
    yield
    if stop_ticker:
        stop_ticker()
    if stop_pulse:
        stop_pulse()


# the engine's own lines (engine.request and any engine.* logger) go to the server's output beside uvicorn's
if not logging.getLogger().handlers:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

app = FastAPI(title="Cornerstone engine", lifespan=lifespan)

app.include_router(runs.health_router)
app.include_router(runs.runs_router)
app.include_router(children.router)
app.include_router(capture.router)
app.include_router(graph.router)
app.include_router(bank.router)
app.include_router(week.router)
app.include_router(library.router)
app.include_router(focus.router)
app.include_router(maker.router)
app.include_router(paper_edit.router)
app.include_router(card.router)
app.include_router(parent.router)
app.include_router(assessment_note.router)
app.include_router(upload.router)
app.include_router(samples.router)
app.include_router(timetable.keyed)
app.include_router(timetable_build.keyed)
app.include_router(timetable_pattern.keyed)
app.include_router(timetable_rules.keyed)
app.include_router(timetable_solve.keyed)
app.include_router(plan.keyed)
app.include_router(timetable_hand.keyed)
app.include_router(timetable_picker.keyed)
app.include_router(curriculum.keyed)
app.include_router(curriculum_edit.keyed)
app.include_router(attendance.keyed)
app.include_router(feedback.keyed)
app.include_router(levels.keyed)
app.include_router(k2.router)
app.include_router(gold.router)
app.include_router(offers.router)
app.include_router(approve.router)
app.include_router(page.router)
app.include_router(lesson.keyed)
app.include_router(voice.router)
app.include_router(voice.keyed)
app.include_router(reports.router)
app.include_router(staff.router)
app.include_router(materials.keyed)
app.include_router(materials_items.keyed)
app.include_router(materials_items.taught)
app.include_router(materials_school.keyed)
app.include_router(money_claims.keyed)
app.include_router(fees.keyed)
app.include_router(desk.keyed)
app.include_router(desk.hook)
app.include_router(notices.keyed)
app.include_router(work.keyed)
app.include_router(work_ask.keyed)
app.include_router(admissions.router)
app.include_router(money_queue.keyed)
app.include_router(money_rules.keyed)
app.include_router(stock.keyed)
app.include_router(bulk.keyed)
app.include_router(studio.keyed)

# A scan is sent by the educator's browser from the site's own address (ADR 0092), so the browser must be let read the
# answer. Any origin: no route trusts a cookie or the caller's address — each asks for the engine's key, or for the
# upload token only the site can sign — so a page elsewhere gains nothing it could not do without a browser.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["POST"],
    allow_headers=["x-upload-token"],
    max_age=3600,
)
# outermost: it times every request, CORS included, and sees an error no handler turned into an answer
app.add_middleware(RequestLog)


@app.exception_handler(InProgress)
def in_progress(request: Request, exc: InProgress) -> JSONResponse:
    # A genuine concurrent duplicate (the same Idempotency-Key arrived twice before the first
    # finished) is the caller's to retry, not this process's to guess at — 409, not 500.
    return JSONResponse(status_code=409, content={"detail": str(exc)})


@app.exception_handler(LockNotAvailable)
@app.exception_handler(DeadlockDetected)
def at_the_same_moment(request: Request, exc: Exception) -> JSONResponse:
    # two people changed the same rows at once and the database let one through
    return JSONResponse(
        status_code=409,
        content={
            "detail": "Someone else was changing this, or its scan was being read, at the same moment. Read the page again before trying once more."
        },
    )


@app.exception_handler(MissingSetting)
def missing_setting(request: Request, exc: MissingSetting) -> JSONResponse:
    # a setting row this database should hold is not there: the school's to load, never a guess (503, with why)
    return JSONResponse(status_code=503, content={"detail": str(exc)})


@app.exception_handler(NotAWeek)
def not_a_week(request: Request, exc: NotAWeek) -> JSONResponse:
    # a week is named by its ISO label (CP-27: weeks are dates); any other is refused in words, never guessed
    return JSONResponse(status_code=422, content={"detail": str(exc)})
