"""The upload screens' routes (ADR 0220): `POST /bulk/{kind}/check` judges every row of a file and keeps nothing,
`POST /bulk/{kind}/load` saves the rows the uploader kept, all or none, and `POST /bulk/{kind}/may` says whether the
signed-in person may use the upload at all. Only wiring: each kind's rules are its
`core/bulk_<kind>.py`, the two steps are `core/bulk.py`. As Money's and Stock's, the body carries `actor`, the
signed-in person's email; a refusal of the whole file is a 4xx with its words (403 not allowed, 422 not possible), and
a load that saved nothing because a row no longer passes is a 409 whose detail holds every row's verdict."""

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from engine.api.deps import get_conn, require_engine_key
from engine.core import bulk, bulk_catalogue, bulk_expense, bulk_stock, signer
from engine.w1_bank import bulk_activities, bulk_curriculum

keyed = APIRouter(prefix="/bulk", dependencies=[Depends(require_engine_key)])

KINDS: dict[str, bulk.Kind] = {
    k.name: k
    for k in (
        bulk_stock.KIND,
        bulk_catalogue.KIND,
        bulk_expense.KIND,
        bulk_curriculum.OBJECTIVES,
        bulk_activities.ACTIVITIES,
    )
}


class Row(BaseModel):
    row: int
    cells: dict[str, str]
    choice: dict[str, str | bool] = {}


class Upload(BaseModel):
    actor: str
    rows: list[Row]


def _kind(name: str) -> bulk.Kind:
    if name not in KINDS:
        raise HTTPException(status_code=404, detail=f"There is no upload called {name}.")
    return KINDS[name]


def _staff(conn: Any, actor: str) -> str:
    sid = signer.lookup(conn, actor)
    if sid is None:
        raise HTTPException(status_code=403, detail="This sign-in is not on the staff list.")
    return sid


def _said(conn: Any, name: str, body: Upload, step: Any) -> dict[str, Any]:
    kind = _kind(name)
    try:
        return step(conn, kind, _staff(conn, body.actor), [r.model_dump() for r in body.rows])
    except PermissionError as no:
        raise HTTPException(status_code=403, detail=str(no)) from no
    except ValueError as no:
        raise HTTPException(status_code=422, detail=str(no)) from no


class Who(BaseModel):
    actor: str


@keyed.post("/{name}/may")
def may(name: str, body: Who, conn=Depends(get_conn, scope="function")) -> dict[str, bool]:
    """Whether this sign-in may use the upload, before a file is chosen (a refusal is still said again at check)."""
    return {"may": bulk.may(conn, _kind(name), _staff(conn, body.actor))}


@keyed.post("/{name}/check")
def check(name: str, body: Upload, conn=Depends(get_conn, scope="function")) -> dict[str, Any]:
    return _said(conn, name, body, bulk.check)


@keyed.post("/{name}/load")
def load(name: str, body: Upload, conn=Depends(get_conn, scope="function")) -> dict[str, Any]:
    try:
        return _said(conn, name, body, bulk.load)
    except bulk.NotSaved as no:
        raise HTTPException(
            status_code=409,
            detail={"message": str(no), "rows": no.verdicts, "counts": bulk.counts(no.verdicts)},
        ) from no
