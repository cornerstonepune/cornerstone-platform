"""The Work assistant over HTTP (ADR 0264): `POST /work/ask` answers a typed question, `POST /work/ask/voice` a spoken one (the
recording goes to the speech adapter, then the same question). Only wiring: the reads, the checks and the log are `work/ask.py`'s;
the model is the adapter this route passes in. From the website with the engine's key and the person's email as `actor`, whose
staff id the engine finds; the pilot switch (`work.ask`) is checked first, before anything is read."""

import base64
import binascii

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from engine.adapters import llm, speech
from engine.api.deps import get_conn, require_engine_key
from engine.core import db
from engine.work import ask

keyed = APIRouter(prefix="/work", dependencies=[Depends(require_engine_key)])

OFF = "The assistant is not switched on yet."
MAX_AUDIO = 4 * 1024 * 1024


class Question(BaseModel):
    actor: str
    question: str = ""


class Spoken(BaseModel):
    actor: str
    audio_b64: str
    filename: str = "question.webm"


def _staff(conn, actor: str):
    sid = db.one(conn, "select public.staff_of_email(%s) as id", (actor,))["id"]
    if sid is None:
        raise HTTPException(403, "This sign-in is not on the staff list.")
    return sid


def _answered(conn, actor: str, text: str, via: str) -> dict:
    staff = _staff(conn, actor)
    meta: dict = {}

    def model(vars_: dict, version: int | None) -> dict:
        return llm.generate(
            conn, ask.PURPOSE, vars_, version=version, meta=meta, about="ask", within_s=llm.PERSON_WAITS_S
        )

    try:
        if not ask.open_to(conn, staff):
            raise ask.Refused("The assistant is not open to you yet.", 403)
        llm.active_prompt(conn, ask.PURPOSE)  # not switched on until its eval is met: 503
        got = ask.ask(conn, staff, actor, text, model, meta, via)
    except ask.Refused as no:
        conn.commit()
        raise HTTPException(no.status, str(no)) from None
    except llm.LLMError as e:
        conn.commit()  # the flow_run row of a call that was made
        if str(e).startswith("no "):
            raise HTTPException(503, OFF) from None
        raise HTTPException(
            424, "The assistant could not answer just now. Try again in a few minutes."
        ) from None
    conn.commit()
    return got


@keyed.post("/ask")
def ask_route(body: Question, conn=Depends(get_conn, scope="function")) -> dict:
    """A typed question → {"id", "answer", "intent", "sources", "people", "question"}. 503: not switched on; 403: not open to this
    person; 422: no question; 429: enough for today; 424: the model did not answer."""
    return _answered(conn, body.actor, body.question, "text")


@keyed.post("/ask/voice")
def ask_voice(body: Spoken, conn=Depends(get_conn, scope="function")) -> dict:
    """A recording of a question → the same answer, plus `heard`, the words the speech service made of it."""
    staff = _staff(conn, body.actor)
    if not ask.open_to(conn, staff):
        raise HTTPException(403, "The assistant is not open to you yet.")
    try:
        llm.active_prompt(conn, ask.PURPOSE)  # before the speech service is paid for
    except llm.LLMError:
        raise HTTPException(503, OFF) from None
    try:
        ask.check_cap(conn, staff)  # nor is it paid for by someone with no questions left today
    except ask.Refused as no:
        raise HTTPException(no.status, str(no)) from None
    try:
        audio = base64.b64decode(body.audio_b64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "The recording could not be read. Try again.") from None
    if not audio or len(audio) > MAX_AUDIO:
        raise HTTPException(422, "The recording is empty or too long. Try again with a shorter question.")
    try:
        heard = speech.transcribe(audio, body.filename[-100:], []).transcript.strip()
    except speech.SpeechError:
        raise HTTPException(503, "Voice is not switched on yet. Type your question.") from None
    return {**_answered(conn, body.actor, heard, "voice"), "heard": heard}
