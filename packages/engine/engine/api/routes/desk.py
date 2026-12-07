"""The parent desk's outside door (ADR 0145 item 8): the WhatsApp desk (F4) will post what a parent sends here, with the
engine's key. Nothing calls it yet. Only wiring: finding the parent and filing is `desk/requests.py`'s."""

import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from engine.api.deps import get_conn, require_engine_key
from engine.core import db
from engine.desk import requests

keyed = APIRouter(prefix="/desk", dependencies=[Depends(require_engine_key)])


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
