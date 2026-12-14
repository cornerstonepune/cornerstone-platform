"""N3/N9, over HTTP: ingest a scan, mark it again if the rule changed, commit a child's confirmed
answers as evidence. Every route is a thin idempotent wrapper over the same functions the CLI
calls (`engine/legacy.py`) — no logic lives here, only request/response shaping (rule 3, extended
to this HTTP layer: it orchestrates, it does not decide)."""

from pathlib import Path

import pymupdf
from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Response

from engine.api.deps import get_conn, get_tenant_id, require_engine_key
from engine.api.idempotency import derive_key, run_idempotent
from engine.api.models import (
    CommitRequest,
    CommitResponse,
    CorrectRequest,
    CorrectResponse,
    GivePageRequest,
    GivePageResponse,
    IngestRequest,
    IngestResponse,
    KeyRequest,
    KeyResponse,
    MarkRequest,
    MarkResponse,
    NameMistakeRequest,
    OrderPagesRequest,
    PageChoiceRequest,
    ReadAgainRequest,
    ReadFileRequest,
    ReadFileResponse,
    TrustedResponse,
)
from engine.w3_read import (
    again,
    copy_scores,
    inbox,
    keys,
    legacy,
    marking,
    naming,
    page_order,
    same_page,
    whose_paper,
)

router = APIRouter(dependencies=[Depends(require_engine_key)])


@router.post("/ingest", response_model=IngestResponse)
def ingest(
    body: IngestRequest,
    idempotency_key: str | None = Header(None, alias="Idempotency-Key"),
    conn=Depends(get_conn, scope="function"),
    tenant_id: str = Depends(get_tenant_id),
):
    key = idempotency_key or derive_key(body.model_dump())

    def run():
        summary = legacy.import_scan(
            conn,
            body.path,
            body.paper_code,
            body.child_id,
            body.actor,
            pages=body.pages,
            masks=body.masks,
        )
        return {
            "capture_id": str(summary["capture_id"]),
            "pages": summary["pages"],
            "n_results": len(summary["results"]),
            "n_unmatched": len(summary["unmatched"]),
            "n_notes": len(summary["notes"]),
        }

    result, already = run_idempotent(conn, tenant_id, "ingest", key, body.model_dump(), run)
    return {**result, "already": already}


@router.post("/mark", response_model=MarkResponse)
def mark(
    body: MarkRequest,
    idempotency_key: str | None = Header(None, alias="Idempotency-Key"),
    conn=Depends(get_conn, scope="function"),
    tenant_id: str = Depends(get_tenant_id),
):
    key = idempotency_key or derive_key(body.model_dump())
    result, already = run_idempotent(
        conn,
        tenant_id,
        "mark",
        key,
        body.model_dump(),
        lambda: {"changed": again.remark(conn, body.child_id)},
    )
    return {**result, "already": already}


@router.post("/commit", response_model=CommitResponse)
def commit(
    body: CommitRequest,
    idempotency_key: str | None = Header(None, alias="Idempotency-Key"),
    conn=Depends(get_conn, scope="function"),
    tenant_id: str = Depends(get_tenant_id),
):
    key = idempotency_key or derive_key(body.model_dump())
    result, already = run_idempotent(
        conn,
        tenant_id,
        "commit",
        key,
        body.model_dump(),
        lambda: {"confirmed": marking.confirm(conn, body.child_id, body.by)},
    )
    return {**result, "already": already}


@router.post("/capture/correct", response_model=CorrectResponse)
def correct(body: CorrectRequest, conn=Depends(get_conn, scope="function")) -> dict:
    """A person says what a child actually wrote, and the answer is marked again from it.

    Not idempotency-wrapped: a second correction of the same answer is a SECOND fact, not a repeat
    of the first — a teacher who looks again and changes their mind must leave both rows behind
    (rule 4). The append-only table is what makes that safe.

    A check may be the one that earns its kind the reader's trust (ADR 0032): what that trust settles is marked again
    in the same transaction (`again.trusted`); the child's notebook is built from the checks when it is next read.
    """
    try:
        out = marking.correct(conn, body.result_id, body.human_read, body.by, once=body.once)
    except ValueError as why:
        raise HTTPException(status_code=409, detail=str(why)) from why
    again.trusted(conn)
    return out


@router.post("/capture/trusted", response_model=TrustedResponse)
def trusted(conn=Depends(get_conn, scope="function")) -> dict:
    """Every answer the reader's trust now settles, marked again (`again.trusted`): the website asks after a person
    signs off a paper, a check it writes itself (each child's notebook is built from the checks when it is read).
    Safe to repeat: a second call finds nothing left to change."""
    marked = again.trusted(conn)
    return {"marked_again": marked}


@router.post("/paper/key", response_model=KeyResponse)
def change_key(body: KeyRequest, conn=Depends(get_conn, scope="function")) -> dict:
    """An educator changes the right answer of the question an answer is to, for every child (`keys.change`, ADR 0045).
    Not idempotency-wrapped: each change is its own row, as a correction is. Code's refusal is a 409 in its words."""
    try:
        return keys.change_from(conn, body.result_id, body.answer, body.by)
    except ValueError as why:
        raise HTTPException(status_code=409, detail=str(why)) from why


@router.get("/capture/{capture_id}/keys")
def capture_keys(capture_id: str, conn=Depends(get_conn, scope="function")) -> dict:
    """Each answer on a capture → the right answer its card prints, as stored, and who changed it (`keys.shown`)."""
    return {r["id"]: r for r in keys.shown(conn, capture_id)}


@router.get("/capture/{capture_id}/proof")
def capture_proof(capture_id: str, page: int = 1, conn=Depends(get_conn, scope="function")) -> dict:
    """Whose paper this page is (`whose_paper.proof`): the scan, the copy, the page, the printed code, and a notice where
    the page may not be this child's. `may_confirm` is what the screen reads to allow Yes."""
    p = whose_paper.proof(conn, capture_id, page)
    if p is None:
        raise HTTPException(status_code=404, detail="no such capture")
    return {**p, "may_confirm": whose_paper.may_confirm(p)}


@router.post("/paper/page-choice")
def page_choice(body: PageChoiceRequest, conn=Depends(get_conn, scope="function")) -> dict:
    """A person says a page with a notice is, or is not, the child's (`whose_paper.choose`): a new row each time."""
    try:
        p = whose_paper.choose(conn, body.capture_id, body.file_page, body.choice, body.by)
    except ValueError as why:
        raise HTTPException(status_code=409, detail=str(why)) from why
    return {**p, "may_confirm": whose_paper.may_confirm(p)}


@router.get("/capture/{capture_id}/page/{page_no}.jpg")
def capture_page(
    capture_id: str, page_no: int, box: str = "", conn=Depends(get_conn, scope="function")
) -> Response:
    """The photograph a reading came from — the whole page, or the patch one answer sits in.

    The approval screen's whole reason for existing: a teacher confirms what a child wrote by
    looking at what the child wrote, not by trusting a row. The scan itself never enters git or the
    database (rule 6) — it stays on the school's disk and is served from there, by the one process
    that already knows how to open it.
    """
    row = conn.execute("select path from capture where id = %s", (capture_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="no such capture")
    path = Path(row["path"]).expanduser()
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"the scan is not on this machine: {row['path']}")
    try:
        want = [float(v) for v in box.split(",")] if box else None
    except ValueError:
        raise HTTPException(status_code=400, detail="box must be left,top,right,bottom") from None
    if want is not None and len(want) != 4:
        raise HTTPException(status_code=400, detail="box must be left,top,right,bottom")
    return Response(content=legacy.page_crop(path, page_no, want), media_type="image/jpeg")


@router.get("/capture/{capture_id}/pages")
def capture_pages(capture_id: str, conn=Depends(get_conn, scope="function")) -> list[dict]:
    """Each page of the paper a capture has answers on: found or not, and in words why not
    (`same_page.pages_of`, goals/img_page_one_and_two_same_photo.yaml) — so the screen never draws a page twice."""
    return same_page.pages_of(conn, capture_id)


@router.post("/read/file", response_model=ReadFileResponse)
def read_file(
    body: ReadFileRequest,
    background: BackgroundTasks,
    tenant_id: str = Depends(get_tenant_id),
):
    """N8: a scan arrives as a Drive link. The file is fetched into the engine's inbox now, and read after this
    answers (`inbox.read`, its own connection): sorting sixteen photographed pages and reading every box on them
    takes minutes, and the caller — the site, or the n8n Drive flow — waits seconds. Whose the answers are is the
    code on each page's; a copy printed bare is reported, never guessed."""
    try:
        path = inbox.fetch(body.url)
    except ValueError as why:
        raise HTTPException(status_code=400, detail=str(why)) from why
    with pymupdf.open(path) as doc:
        pages = len(doc)
    try:
        run_id = inbox.start(tenant_id, path, body.actor, pages=pages)
    except inbox.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no
    background.add_task(inbox.read, run_id, path, body.actor, body.again)
    return {"run_id": run_id, "pages": pages}


@router.post("/read/run/{run_id}/page", response_model=GivePageResponse)
def give_page(
    run_id: str, body: GivePageRequest, background: BackgroundTasks, conn=Depends(get_conn, scope="function")
):
    """A person says whose a page with no code is (goals/ux9a-no-guessed-pages.yaml): kept on the file's run, and the
    file read again after this answers, the page as that child's (`inbox.give`, `inbox.read`). Until then it is read
    as nobody's: the engine never guesses a page's child."""
    try:
        path = inbox.give(conn, run_id, body.page, body.child_id, body.by, code=body.code, skip=body.skip)
    except inbox.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no
    conn.commit()  # the run says "running" before its reading starts, as `inbox.start` does
    if path:
        background.add_task(inbox.read, run_id, path, body.by)
    return {"run_id": run_id, "read": path is not None}


@router.post("/read/run/{run_id}/order", response_model=GivePageResponse)
def order_pages(
    run_id: str,
    body: OrderPagesRequest,
    background: BackgroundTasks,
    conn=Depends(get_conn, scope="function"),
):
    """A person says which page of a child's paper each photograph is, where the engine could not tell them apart
    (ADR 0226): kept on the file's run, and the file read again after this answers (`page_order.say`, `inbox.read`)."""
    try:
        path = page_order.say(conn, run_id, body.code, body.pages, body.by)
    except inbox.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no
    conn.commit()
    background.add_task(inbox.read, run_id, path, body.by)
    return {"run_id": run_id, "read": True}


@router.post("/read/run/{run_id}/again", response_model=ReadFileResponse)
def read_run_again(
    run_id: str, body: ReadAgainRequest, background: BackgroundTasks, conn=Depends(get_conn, scope="function")
):
    """A file sent to be read, read afresh (goals/ck2-photograph-is-its-page.yaml): a run of its own, every copy no
    person has worked on read anew and its old reading superseded, a person's checks kept (`inbox.again`). Not while
    any run of the file is being read (`inbox.start`)."""
    try:
        path, tenant = inbox.again(conn, run_id)
        with pymupdf.open(path) as doc:
            pages = len(doc)
        new = inbox.start(tenant, path, body.by, pages=pages, of_run=run_id)
    except inbox.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no
    background.add_task(inbox.read, new, path, body.by, True)
    return {"run_id": new, "pages": pages}


@router.get("/read/run/{run_id}/page/{page_no}.jpg")
def run_page(run_id: str, page_no: int, conn=Depends(get_conn, scope="function")) -> Response:
    """One page of a file sent to be read, small, for a person to see whose it is (`inbox.page_jpg`)."""
    try:
        return Response(content=inbox.page_jpg(conn, run_id, page_no), media_type="image/jpeg")
    except inbox.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no


@router.get("/read/scan/{name}/copies")
def scan_copies(name: str, conn=Depends(get_conn, scope="function")) -> list[dict]:
    """Every copy read from one scanned file, and each child's score by roll number (`copy_scores.of_scan`)."""
    return copy_scores.of_scan(conn, name)


@router.get("/capture/{capture_id}/readings")
def capture_readings(capture_id: str, conn=Depends(get_conn, scope="function")) -> list[dict]:
    """How the reader left every answer on one copy, and why each waits (`copy_scores.readings`)."""
    return copy_scores.readings(conn, capture_id)


@router.get("/capture/{capture_id}/mistakes")
def capture_mistakes(capture_id: str, conn=Depends(get_conn, scope="function")) -> dict:
    """Each wrong answer on one copy that no named mistake explains, with Jev's shortlist (`naming.unnamed`)."""
    return naming.unnamed(conn, capture_id)


@router.post("/capture/mistake")
def name_mistake(body: NameMistakeRequest, conn=Depends(get_conn, scope="function")) -> dict:
    """A person names the mistake behind such an answer (`naming.name_mistake`); a refusal says why."""
    try:
        return naming.name_mistake(conn, body.result_id, body.code, body.by, body.proposed)
    except ValueError as e:
        raise HTTPException(409, str(e)) from e
