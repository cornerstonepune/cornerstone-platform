"""The assessment note over HTTP (ADR 0182): a child's note on one assessment — read, written, edited, rewritten on an
educator's ask, approved — and the class's notes written and approved together (`w4_close/assessment_note.py`)."""

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field

from engine.adapters import llm
from engine.api.deps import get_conn, require_engine_key
from engine.api.models import CardConfirmRequest
from engine.w4_close import assessment_note as N

router = APIRouter(dependencies=[Depends(require_engine_key)])


class Edit(BaseModel):
    by: str = Field(min_length=1, max_length=200)
    words: dict


class Rewrite(BaseModel):
    by: str = Field(min_length=1, max_length=200)
    part: str
    ask: str = Field(min_length=1, max_length=1000)


def _child(conn, child_id):
    if not conn.execute("select 1 from child where id::text = %s", (child_id,)).fetchone():
        raise HTTPException(404, f"no child {child_id}")


@router.get("/child/{child_id}/assessment/{key}/note")
def newest(child_id: str, key: str, conn=Depends(get_conn, scope="function")):
    """The newest note (or null), the facts a note written now would rest on, and whether the prompt may write one."""
    _child(conn, child_id)
    ready = conn.execute("select 1 from prompt where purpose = %s and active", (N.PURPOSE,)).fetchone()
    return {**N.latest(conn, child_id, key), "ready": bool(ready)}


@router.post("/child/{child_id}/assessment/{key}/note", status_code=202)
def write(
    child_id: str,
    key: str,
    body: CardConfirmRequest,
    background: BackgroundTasks,
    conn=Depends(get_conn, scope="function"),
):
    """Start writing a note → {run_id}; `/runs/{run_id}` says ok, or why not."""
    _child(conn, child_id)
    if N.facts(conn, child_id, key) is None:
        raise HTTPException(409, "no answer of this child's has been signed off in this assessment")
    run_id = N.start(f"{body.by}: {child_id} {key}")
    background.add_task(N.write, run_id, child_id, key)
    return {"run_id": run_id, "by": body.by}


@router.post("/child/{child_id}/assessment/{key}/note/{note_id}/edit")
def edit(child_id: str, key: str, note_id: str, body: Edit, conn=Depends(get_conn, scope="function")):
    """An educator's own words, held to the facts → {"problems", "note"}; kept only when there are none."""
    _child(conn, child_id)
    try:
        out = N.edit(conn, child_id, key, note_id, body.words, body.by)
    except LookupError as e:
        raise HTTPException(409, str(e))
    return {**out, **N.latest(conn, child_id, key)}


@router.post("/child/{child_id}/assessment/{key}/note/{note_id}/rewrite")
def rewrite(child_id: str, key: str, note_id: str, body: Rewrite, conn=Depends(get_conn, scope="function")):
    """The model rewrites one part as asked → {"problems", "note"}; 503, with why, when the writer is unavailable."""
    _child(conn, child_id)
    try:
        out = N.rewrite(conn, child_id, key, note_id, body.part, body.ask, body.by)
    except LookupError as e:
        raise HTTPException(409, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    except llm.LLMError as e:
        raise HTTPException(503, f"the writer is unavailable: {e}")
    return {**out, **N.latest(conn, child_id, key)}


@router.post("/child/{child_id}/assessment/{key}/note/{note_id}/approve")
def approve(
    child_id: str, key: str, note_id: str, body: CardConfirmRequest, conn=Depends(get_conn, scope="function")
):
    _child(conn, child_id)
    try:
        N.approve(conn, child_id, key, note_id, body.by)
    except LookupError as e:
        raise HTTPException(409, str(e))
    return N.latest(conn, child_id, key)


@router.post("/assessment/{key}/notes/approve-all")
def approve_all(key: str, body: CardConfirmRequest, conn=Depends(get_conn, scope="function")):
    return {"approved": N.approve_all(conn, key, body.by)}


@router.post("/assessment/{key}/notes/write", status_code=202)
def write_class(key: str, body: CardConfirmRequest, background: BackgroundTasks):
    """Write the notes the class lacks or whose answers have changed, one at a time → {run_id}."""
    run_id = N.start(f"{body.by}: class {key}")
    background.add_task(N.write_class, run_id, key)
    return {"run_id": run_id, "by": body.by}
