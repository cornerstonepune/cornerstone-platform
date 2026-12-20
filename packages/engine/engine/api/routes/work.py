"""Work over HTTP (ADR 0260). Draft a playbook from last year's files: Work › Playbooks sends the event's name and the files, and
gets back a draft to review. Only wiring: the checks are `work/playbook_draft.py`'s; the model is the adapter this route passes in.
The website checks the right `playbooks` before it asks. Nothing is saved here but the model call's own flow_run row."""

import base64
import binascii
import os

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from engine.adapters import llm, speech
from engine.api.deps import get_conn, require_engine_key
from engine.core import db
from engine.work import playbook_draft

keyed = APIRouter(prefix="/work", dependencies=[Depends(require_engine_key)])


class PlaybookFile(BaseModel):
    name: str
    b64: str


class PlaybookAsk(BaseModel):
    event: str = ""
    files: list[PlaybookFile] = []


@keyed.post("/playbooks/draft")
def playbook_draft_ask(body: PlaybookAsk, conn=Depends(get_conn, scope="function")) -> dict:
    """Draft a playbook from last year's files → {"name", "purpose", "steps", "unclear"}. 503: the prompt is not switched on;
    422: the ask, a file or the model's draft could not be used; 424: the model did not answer."""
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    try:
        files = [(f.name[-200:], base64.b64decode(f.b64, validate=True)) for f in body.files]
    except (binascii.Error, ValueError):
        raise HTTPException(422, "A file could not be read. Choose it again.") from None

    def model(vars_: dict, version: int | None) -> dict:
        return llm.generate(conn, playbook_draft.PURPOSE, vars_, version=version, about="playbook")

    try:
        got = playbook_draft.draft(conn, tenant, model, body.event, files)
    except playbook_draft.Refused as no:
        conn.commit()
        raise HTTPException(no.status, str(no)) from None
    except llm.LLMError as e:
        conn.commit()  # the flow_run row of a call that was made
        if str(e).startswith("no "):  # no active prompt row yet: it waits for its eval
            raise HTTPException(503, "Drafting is not switched on yet.") from None
        raise HTTPException(424, f"The AI could not answer just now: {e}") from None
    conn.commit()
    return got


class HearAsk(BaseModel):
    audio_b64: str
    filename: str = "voice.webm"


@keyed.post("/chat/hear")
def chat_hear(body: HearAsk) -> dict:
    """The words of a staff chat voice note (ADR 0261) → {"heard"}. The site sends the recording of the writer's own note and keeps
    the words with the message. Nothing is stored here. Without a speech-to-text key the note simply has no words ("heard" is
    empty). 422: the recording could not be read; 424: speech to text did not answer."""
    try:
        audio = base64.b64decode(body.audio_b64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "The recording could not be read.") from None
    if not audio or not os.environ.get("SARVAM_API_KEY"):
        return {"heard": ""}
    try:
        return {"heard": speech.transcribe(audio, body.filename[-80:] or "voice.webm", []).transcript.strip()}
    except speech.SpeechError as e:
        raise HTTPException(424, f"The voice note could not be turned into words: {e}.") from None
