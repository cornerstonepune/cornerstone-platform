"""The fee account's one engine route (ADR 0144): the office uploads a bank statement on SO-bank-tally and the site sends
its text here. Only wiring: reading the statement and proposing payments is `fees/tally.py`'s. The site calls with the
engine's key and the person's email as `actor`; payments, reversals, cheques and confirmations are rows the site
writes itself, which the database holds to its rules."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from engine.api.deps import get_conn, require_engine_key
from engine.core import signer
from engine.fees import remind, tally

keyed = APIRouter(prefix="/fees", dependencies=[Depends(require_engine_key)])


class Statement(BaseModel):
    actor: str
    file_name: str
    text: str


@keyed.post("/statement")
def statement(body: Statement, conn=Depends(get_conn, scope="function")):
    """The statement's money-in lines stored and payments proposed: the counts (`tally.Loaded`). A file whose headings
    do not read is a 422 with the words of what it needs."""
    if signer.lookup(conn, body.actor) is None:
        raise HTTPException(status_code=403, detail="This sign-in is not on the staff list.")
    try:
        return tally.load(conn, body.file_name, body.text, by=body.actor)
    except ValueError as no:
        raise HTTPException(status_code=422, detail=str(no)) from no


class Family(BaseModel):
    actor: str
    family_id: UUID


@keyed.post("/reminder")
def reminder(body: Family, conn=Depends(get_conn, scope="function")):
    """One family's WhatsApp reminder for the fee desk's panel: its state, the amount due and one link per parent with a
    phone (`remind.family`). Names and phones are not logged."""
    if signer.lookup(conn, body.actor) is None:
        raise HTTPException(status_code=403, detail="This sign-in is not on the staff list.")
    try:
        got = remind.family(conn, str(body.family_id), by=body.actor)
    except LookupError as no:
        raise HTTPException(status_code=404, detail="That family was not found.") from no
    return {
        "state": got["state"],
        "due": remind.rupees(got["due"]),
        "reminders": [
            {"parent_first_name": r.parent_first_name, "wa_link": r.wa_link} for r in got["reminders"]
        ],
    }
