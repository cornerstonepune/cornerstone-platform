"""Draft a notice for me over HTTP (ADR 0257): Parents › Notices sends what a person typed or said, and gets back a title and words
for the form. Only wiring: the checks are `desk/notice_draft.py`'s; the model and speech to text are the adapters this route passes
in. Split from routes/desk.py at its file ceiling. The website checks the right `notices` before it asks."""

import base64
import binascii

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from engine.adapters import llm, speech
from engine.api.deps import get_conn, require_engine_key
from engine.core import db
from engine.desk import notice_draft

keyed = APIRouter(prefix="/desk", dependencies=[Depends(require_engine_key)])


class NoticeAsk(BaseModel):
    ask: str = ""
    audio_b64: str | None = None
    filename: str = ""


@keyed.post("/notices/draft")
def notice_draft_ask(body: NoticeAsk, conn=Depends(get_conn, scope="function")) -> dict:
    """Draft a notice for me (ADR 0257): typed words and/or a recording → {"title", "words", "heard"}. Nothing is written but the
    model call's own flow_run row. The website checks the right `notices` before it asks. 409: the prompt is not switched on;
    422: the ask or the model's draft could not be used; 424: the model or speech to text did not answer."""
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    try:
        audio = base64.b64decode(body.audio_b64, validate=True) if body.audio_b64 else None
    except (binascii.Error, ValueError):
        raise HTTPException(422, "The recording could not be read. Record again.") from None

    def model(vars_: dict, version: int | None) -> dict:
        return llm.generate(
            conn, notice_draft.PURPOSE, vars_, version=version, about="notice", within_s=llm.PERSON_WAITS_S
        )

    def hear(audio: bytes, filename: str, terms: list[str]) -> str:
        return speech.transcribe(audio, filename, terms).transcript

    try:
        got = notice_draft.draft(conn, tenant, model, hear, body.ask, audio, body.filename)
    except notice_draft.Refused as no:
        conn.commit()
        raise HTTPException(no.status, str(no)) from None
    except speech.SpeechError as e:
        raise HTTPException(424, f"The voice note could not be turned into words: {e}.") from None
    except llm.LLMError as e:
        conn.commit()  # the flow_run row of a call that was made
        if str(e).startswith("no "):  # no active prompt row yet: v1 waits for its eval (ADR 0257)
            raise HTTPException(409, "Drafting with AI is not switched on yet.") from None
        raise HTTPException(424, f"The AI could not answer just now: {e}") from None
    conn.commit()
    return got
