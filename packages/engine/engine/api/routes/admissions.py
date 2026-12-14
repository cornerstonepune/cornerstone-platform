"""`POST /admissions/admit` (ADR 0219): the admissions portal hands over one admitted child. Only wiring: the rules are
`engine/family/admit.py`.

The portal is a separate app with its own database; it never holds the engine's key. It sends `X-Admissions-Key`, a
secret that opens this one route and nothing else. A call is run once per admissions lead: a repeat (the portal's
5-minute retry) returns the first call's answer and writes nothing. The stored request holds the lead id only."""

import hmac
import os
from datetime import date

import psycopg
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from engine.api.deps import get_conn
from engine.api.idempotency import InProgress, run_idempotent
from engine.core import db
from engine.family import admit as rules
from engine.fees import charges

KEY_ENV = "ADMISSIONS_KEY"
FLOW = "admissions_admit"


def require_admissions_key(x_admissions_key: str | None = Header(None)) -> None:
    """Unset or empty ADMISSIONS_KEY refuses every call, never accepts one by an unset header."""
    configured = os.environ.get(KEY_ENV)
    if not configured:
        raise HTTPException(status_code=500, detail=f"{KEY_ENV} is not configured")
    if not x_admissions_key or not hmac.compare_digest(x_admissions_key.encode(), configured.encode()):
        raise HTTPException(status_code=401, detail="missing or wrong X-Admissions-Key")


router = APIRouter(prefix="/admissions", dependencies=[Depends(require_admissions_key)])


class Parent(BaseModel):
    first: str = Field(min_length=1, max_length=80)
    last: str = Field("", max_length=80)
    phone: str = Field("", max_length=30)
    email: str = Field("", max_length=120)
    relation: str = Field("", max_length=30)


class Child(BaseModel):
    first: str = Field(min_length=1, max_length=80)
    last: str = Field(min_length=1, max_length=80)
    birthday: date


class Admit(BaseModel):
    lead: str = Field(min_length=1, max_length=64)  # the portal's lead id: one handover per lead
    by: str = Field(min_length=1, max_length=120)  # who pressed Admit in the portal (their email)
    child: Child
    year: str = Field(pattern=r"^\d{4}-\d{2}$")
    grade: str | None = Field(None, max_length=8, pattern=r"^[A-Z0-9]+$")
    campus: str | None = Field(None, max_length=40)
    daycare: bool = False
    joins_on: date | None = None
    parents: list[Parent] = Field(min_length=1, max_length=3)


@router.post("/admit", include_in_schema=False)  # the portal calls it, never the website
def admit(body: Admit, conn=Depends(get_conn, scope="function")) -> dict:
    """→ {"family", "child", "made", "exceptions", "already"}: ids and reasons only. 422 with the reason when the
    year, grade or campus is not the school's; 409 while the same lead is still being handed over."""
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    admission = rules.Admission(
        first=body.child.first,
        last=body.child.last,
        birthday=body.child.birthday,
        year=body.year,
        grade=body.grade,
        campus=body.campus,
        daycare=body.daycare,
        joins_on=body.joins_on,
        parents=tuple(rules.Parent(**p.model_dump()) for p in body.parents),
    )

    def run() -> dict:
        try:
            got = rules.admit(conn, admission, by=f"admissions: {body.by}")
            if (
                got["child"] and "two_families" not in got["exceptions"]
            ):  # ADR 0230: the fee shows on Fees at once
                charges.raise_admitted(conn, got["family"], got["child"], by=f"admissions: {body.by}")
            return dict(got)
        except psycopg.Error as e:  # the database's own words can hold a phone or a name: keep only the code
            raise RuntimeError(
                f"the database refused the handover ({e.sqlstate or type(e).__name__})"
            ) from None

    try:
        result, already = run_idempotent(conn, tenant, FLOW, body.lead, {"lead": body.lead}, run)
    except rules.Refused as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except InProgress as e:
        raise HTTPException(status_code=409, detail="this child is being handed over") from e
    return {**result, "already": already}
