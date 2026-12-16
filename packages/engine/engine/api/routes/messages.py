"""Messages to parents over HTTP (ADR 0241): the website asks the engine to send a draft to the writer's own phone and
email, the first of the three gates. The website has already checked that the caller may write messages (right
`notices`) and passes who they are; the addresses come from the form and are used once, never stored or logged."""

import os

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from engine.adapters.mail import Mail
from engine.adapters.meta import Meta
from engine.api.deps import get_conn, require_engine_key
from engine.core import db
from engine.family import messages

keyed = APIRouter(prefix="/messages", dependencies=[Depends(require_engine_key)])


class TestSend(BaseModel):
    staff_id: str
    phone: str | None = None
    email: str | None = None


@keyed.post("/{message_id}/test")
def send_test(message_id: str, body: TestSend, conn=Depends(get_conn, scope="function")) -> dict:
    """→ {"sent": {way: null | why it was not sent}, "tested": bool}. 404: no such message; 409: not a draft."""
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    try:
        said = messages.send_test(
            conn,
            tenant,
            message_id,
            body.staff_id,
            (body.phone or "").strip() or None,
            (body.email or "").strip() or None,
            Meta.from_env(),
            Mail.from_env(sender_env="PARENT_MAIL_FROM"),
            os.getenv("PARENT_MAIL_REPLY_TO") or None,
        )
    except LookupError:
        raise HTTPException(404, "No such message.") from None
    except ValueError as no:
        raise HTTPException(409, str(no)) from None
    conn.commit()
    tested = db.one(
        conn, "select tested_at is not null as t from parent_message where id = %s", (message_id,)
    )["t"]
    return {"sent": said, "tested": tested}
