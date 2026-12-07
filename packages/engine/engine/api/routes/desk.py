"""The parent desk's doors, all with the engine's key.

- `POST /desk/requests` (ADR 0145 item 8): the WhatsApp desk (F4) will post what a parent sends here. Only wiring:
  finding the parent and filing is `desk/requests.py`'s.
- `/desk/chats…` (ADR 0150 items 3-5, #1108): the educators' parent tickets page (SO-class-desk). The website passes
  the caller's class labels (or `every` for the coordinator and head); who may see which chat, and what is said, is
  `desk/inbox.py`'s. Chatwoot is reached through `get_chat`, the one place the adapter is built. No database. Nothing
  here logs a phone, a label list or a parent's words.
"""

import datetime as dt
import os
from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from engine.adapters.chatwoot import Chatwoot, ChatwootError
from engine.api.deps import get_conn, require_engine_key
from engine.core import db
from engine.desk import inbox, requests  # noqa: F401 (inbox: the /desk/chats bodies, #1108)

keyed = APIRouter(prefix="/desk", dependencies=[Depends(require_engine_key)])

NOT_SET_UP = "The WhatsApp desk is not set up yet."  # 503: Chatwoot.from_env() raised ("… is not set")
NOT_ANSWERING = (
    "The school's WhatsApp desk is not answering. Nothing was sent."  # 502: any other ChatwootError
)
NOT_YOURS = "This ticket is not from a class you teach today: nothing is shown."  # 404: inbox.NotYours
NOT_EVERY = "Only the coordinator or the head puts a chat in a class."  # 403: PermissionError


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


def get_chat() -> Chatwoot:
    """The Chatwoot adapter, `Chatwoot.from_env()`; its ChatwootError → 503 NOT_SET_UP. Tests override this."""
    try:
        return Chatwoot.from_env()
    except ChatwootError:
        raise HTTPException(status_code=503, detail=NOT_SET_UP) from None


def _run[T](work: Callable[[], T]) -> T:
    """Run one desk action, mapping the inbox's refusals to their fixed sentences (never a phone or words)."""
    try:
        return work()
    except inbox.NotYours:
        raise HTTPException(status_code=404, detail=NOT_YOURS) from None
    except PermissionError:
        raise HTTPException(status_code=403, detail=NOT_EVERY) from None
    except ValueError as no:
        raise HTTPException(status_code=422, detail=str(no)) from None
    except ChatwootError:
        raise HTTPException(status_code=502, detail=NOT_ANSWERING) from None


def _split(labels: str) -> list[str]:
    return [x.strip() for x in labels.split(",") if x.strip()]


class Whose(BaseModel):
    labels: list[str] = []  # the caller's class labels, from pii.my_ticket_classes()
    every: bool = False  # the coordinator or the head: every chat of the school's inbox


class Answer(Whose):
    text: str
    note: bool = False  # True: a note for staff only, never sent
    signer: str  # e.g. "Asha (K2 F educator)", the answer's first line


class PutInClass(BaseModel):
    every: bool = False
    label: str  # class-<grade>-<section>


# Every /desk/chats route: inbox.NotYours → 404 NOT_YOURS; PermissionError → 403 NOT_EVERY; ValueError → 422 with its
# words; ChatwootError → 502 NOT_ANSWERING. `labels` in a query is one comma-separated string (empty parts dropped).


@keyed.get("/chats")
def list_chats(
    labels: str = "", every: bool = False, show: str = "waiting", chat=Depends(get_chat)
) -> list[dict]:
    """→ `inbox.queue(...)`."""
    return _run(lambda: inbox.queue(chat, labels=_split(labels), every=every, show=show))


@keyed.get("/chats/{conversation}")
def one_chat(conversation: int, labels: str = "", every: bool = False, chat=Depends(get_chat)) -> dict:
    """→ `inbox.ticket(...)`."""
    return _run(lambda: inbox.ticket(chat, conversation, labels=_split(labels), every=every))


@keyed.post("/chats/{conversation}/answer")
def answer_chat(conversation: int, body: Answer, chat=Depends(get_chat)) -> dict:
    """→ `inbox.answer(..., as_note=body.note, env=os.environ)`: {"as", "why"}."""
    return _run(
        lambda: inbox.answer(
            chat,
            conversation,
            body.text,
            labels=body.labels,
            every=body.every,
            as_note=body.note,
            signer=body.signer,
            env=os.environ,
        )
    )


@keyed.post("/chats/{conversation}/close")
def close_chat(conversation: int, body: Whose, chat=Depends(get_chat)) -> dict:
    """`inbox.close(...)` → {"id": conversation, "state": "answered"}."""
    _run(lambda: inbox.close(chat, conversation, labels=body.labels, every=body.every))
    return {"id": conversation, "state": "answered"}


@keyed.post("/chats/{conversation}/class")
def put_chat_in_class(conversation: int, body: PutInClass, chat=Depends(get_chat)) -> dict:
    """`inbox.put_in_class(...)` → {"id": conversation, "labels": the chat's class labels now}."""
    got = _run(lambda: inbox.put_in_class(chat, conversation, body.label, every=body.every))
    return {"id": conversation, "labels": inbox.classes(got)}
