"""The parent desk's doors. `POST /desk/requests` (ADR 0145 item 8): the WhatsApp desk posts what a parent sends here,
with the engine's key. `POST /desk/chatwoot` (ADR 0147 item 6): Chatwoot's webhook, signed by Chatwoot instead of the
engine's key. Only wiring: finding the parent, filing and routing are `desk/requests.py`'s and `desk/router.py`'s."""

import datetime as dt
import json
import os
import time

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel

from engine.api.deps import get_conn, require_engine_key
from engine.core import db
from engine.desk import requests, router

keyed = APIRouter(prefix="/desk", dependencies=[Depends(require_engine_key)])
hook = APIRouter(prefix="/desk")  # no engine key: Chatwoot cannot send it; it signs each call instead


class Outside(BaseModel):
    kind: str
    phone: str
    text: str
    child: str | None = None
    first_day: dt.date | None = None
    last_day: dt.date | None = None


@keyed.post("/requests")
def file_request(body: Outside, conn=Depends(get_conn, scope="function")) -> dict:
    """→ {"id": <the new request's id as text>}. The school is the one `db.tenant_slug()` names. `requests.file_from_outside`
    raising LookupError → 404 "Not a parent's number: nothing was filed."; ValueError → 422 with its words and
    ": nothing was filed."."""
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    try:
        made = requests.file_from_outside(
            conn,
            tenant,
            kind=body.kind,
            phone=body.phone,
            text=body.text,
            child=body.child,
            first_day=body.first_day,
            last_day=body.last_day,
        )
    except LookupError as no:
        raise HTTPException(status_code=404, detail="Not a parent's number: nothing was filed.") from no
    except ValueError as no:
        raise HTTPException(status_code=422, detail=f"{no}: nothing was filed.") from no
    return {"id": str(made)}


def get_chat() -> router.Chat:
    """The school's Chatwoot from the environment (engine/adapters/chatwoot.py, #1075). Tests override this."""
    from engine.adapters.chatwoot import Chatwoot

    return Chatwoot.from_env()


async def raw_body(request: Request) -> bytes:
    """The body exactly as sent: the signature is over these bytes, not over parsed JSON."""
    return await request.body()


@hook.post("/chatwoot", include_in_schema=False)  # Chatwoot calls it, never the website
def chatwoot_event(
    body: bytes = Depends(raw_body),
    x_chatwoot_signature: str | None = Header(None),
    x_chatwoot_timestamp: str | None = Header(None),
    conn=Depends(get_conn, scope="function"),
    chat: router.Chat = Depends(get_chat),
) -> dict:
    """One Chatwoot event → {"routed": "class" | "office" | "unknown" | "ignored"}. Nothing else is answered: no name,
    no phone.

    1. `os.environ.get(router.SECRET_ENV)` unset or empty → 500 "CHATWOOT_WEBHOOK_SECRET is not configured" (refuse
       every call, never accept one); `router.signed(secret, x_chatwoot_timestamp, body, x_chatwoot_signature,
       time.time())` False → 401 "not signed by the school's Chatwoot". Both before anything is read or written.
    2. `json.loads(body)`; not a dict, or `event` != "conversation_created", or `id` not an int → {"routed": "ignored"}.
    3. The school is the one `db.tenant_slug()` names; `router.route(conn, tenant, chat, event["id"],
       router.phone_of(event), dict(os.environ))` → {"routed": <what it gave>}."""
    secret = os.environ.get(router.SECRET_ENV)
    if not secret:
        raise HTTPException(status_code=500, detail="CHATWOOT_WEBHOOK_SECRET is not configured")
    if not router.signed(secret, x_chatwoot_timestamp, body, x_chatwoot_signature, time.time()):
        raise HTTPException(status_code=401, detail="not signed by the school's Chatwoot")
    try:
        event = json.loads(body)
    except ValueError:
        return {"routed": "ignored"}
    conversation = event.get("id") if isinstance(event, dict) else None
    if (
        not isinstance(event, dict)
        or event.get("event") != "conversation_created"
        or not isinstance(conversation, int)
        or isinstance(conversation, bool)
    ):
        return {"routed": "ignored"}
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    routed = router.route(conn, tenant, chat, conversation, router.phone_of(event), dict(os.environ))
    return {"routed": routed}
