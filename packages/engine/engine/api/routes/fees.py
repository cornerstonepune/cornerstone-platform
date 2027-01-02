"""The fee account's engine routes (ADR 0144): the office uploads a bank statement on SO-bank-tally and the site sends
its text here; SO-care reads a month of daycare bookings (ADR 0159) and keeps a payment claim's screenshot (ADR 0169). Only wiring: reading the statement and proposing payments is `fees/tally.py`'s. The site calls with the
engine's key and the person's email as `actor`; payments, reversals, cheques and confirmations are rows the site
writes itself, which the database holds to its rules."""

import base64
import binascii
import mimetypes
import os
from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel

from engine.adapters import ocr
from engine.adapters.mail import Mail
from engine.api.deps import get_conn, require_engine_key
from engine.core import db, signer
from engine.fees import care, claim_files, receipts, remind, reprice, tally
from engine.fees import claim_read as claim_read_mod

keyed = APIRouter(prefix="/fees", dependencies=[Depends(require_engine_key)])


class Statement(BaseModel):
    actor: str
    file_name: str
    text: str
    account_id: UUID | None = None


@keyed.post("/statement")
def statement(body: Statement, conn=Depends(get_conn, scope="function")):
    """The statement's lines stored (money in, and out too when it says which account it is of) and payments proposed: the counts (`tally.Loaded`). A file whose headings
    do not read is a 422 with the words of what it needs."""
    if signer.lookup(conn, body.actor) is None:
        raise HTTPException(status_code=403, detail="This sign-in is not on the staff list.")
    try:
        return tally.load(
            conn,
            body.file_name,
            body.text,
            by=body.actor,
            account=str(body.account_id) if body.account_id else None,
        )
    except ValueError as no:
        raise HTTPException(status_code=422, detail=str(no)) from no


class Family(BaseModel):
    actor: str
    family_id: UUID


class Reminder(Family):
    pay_link_for: int | None = None
    site: str | None = None
    # an invoice (ADR 0335): up to which day, and of which of the three
    upto: date | None = None
    covers: Literal["school", "transport", "care"] | None = None


@keyed.post("/reminder")
def reminder(body: Reminder, conn=Depends(get_conn, scope="function")):
    """One family's WhatsApp reminder for the fee desk's panel: its state, the amount due and one link per parent with a
    phone (`remind.family`). Names and phones are not logged."""
    if signer.lookup(conn, body.actor) is None:
        raise HTTPException(status_code=403, detail="This sign-in is not on the staff list.")
    try:
        got = remind.family(
            conn,
            str(body.family_id),
            by=body.actor,
            pay_link_for=body.pay_link_for,
            site=body.site,
            upto=body.upto,
            covers=body.covers,
        )
    except LookupError as no:
        raise HTTPException(status_code=404, detail="That family was not found.") from no
    return {
        "state": got["state"],
        "due": remind.rupees(got["due"]),
        "pay_links": got["pay_links"],
        "reminders": [
            {"parent_first_name": r.parent_first_name, "wa_link": r.wa_link} for r in got["reminders"]
        ],
    }


class Reprice(BaseModel):
    actor: str
    child_id: UUID
    year_label: str
    grade_code: str
    campus_id: UUID
    daycare: bool
    why: str


@keyed.post("/reprice")
def reprice_child(body: Reprice, conn=Depends(get_conn, scope="function")):
    """The families page's "change next year": the child's programme moves and the year's fee follows it
    (`reprice.child`, ADR 0178). A refusal is the engine's words."""
    if signer.lookup(conn, body.actor) is None:
        raise HTTPException(status_code=403, detail="This sign-in is not on the staff list.")
    try:
        got = reprice.child(
            conn,
            str(body.child_id),
            body.year_label,
            body.grade_code,
            campus=str(body.campus_id),
            daycare=body.daycare,
            by=body.actor,
            why=body.why,
        )
    except LookupError as no:
        raise HTTPException(status_code=404, detail="That child was not found.") from no
    except ValueError as no:
        raise HTTPException(status_code=422, detail=str(no)) from no
    return {
        "repriced": got["repriced"],
        "agreed": got["agreed"],
        "before": remind.rupees(got["before"]),
        "after": remind.rupees(got["after"]),
    }


@keyed.get("/care/{month}")
def care_month(month: str, actor: str, conn=Depends(get_conn, scope="function")) -> care.Month:
    """`care.month` for the school `db.tenant_slug()` names. `actor` (the person's email) not on the staff list
    (`signer.lookup` is None): 403 "This sign-in is not on the staff list." `month` not YYYY-MM: 422
    "a month is YYYY-MM, like 2027-01"."""
    if signer.lookup(conn, actor) is None:
        raise HTTPException(status_code=403, detail="This sign-in is not on the staff list.")
    try:
        first = care.first_of(month)
    except ValueError as no:
        raise HTTPException(status_code=422, detail=str(no)) from no
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    return care.month(conn, tenant, first)


class ClaimRead(BaseModel):
    b64: str
    ext: str


def screenshot_lines(data: bytes) -> list[str]:
    """The screenshot's text lines, by the engine's OCR reader (`adapters/ocr.read(data)["lines"]`, each line's text).
    Tests replace this."""
    return [line["text"] for line in ocr.read(data)["lines"]]


@keyed.post("/claims/read")
def claim_read(body: ClaimRead) -> claim_read_mod.Receipt:
    """What a parent's payment screenshot says (ADR 0232): `claim_read.read_receipt(screenshot_lines(data))`. The site
    calls it once it has checked the parent's session or pay link. Only a JPEG, PNG or WebP (by its first bytes, as
    `claim_files.is_photo_or_pdf` reads them) is read; anything else, bad base64, or the reader raising gives all three
    fields None with status 200. Nothing of the image, its text or the reading is kept or logged."""
    empty: claim_read_mod.Receipt = {"reference": None, "amount": None, "paid_on": None}
    try:
        data = base64.b64decode(body.b64, validate=True)
        if not (
            data[:3] == b"\xff\xd8\xff"
            or data[:8] == b"\x89PNG\r\n\x1a\n"
            or (data[:4] == b"RIFF" and data[8:12] == b"WEBP")
        ):
            return empty
        return claim_read_mod.read_receipt(screenshot_lines(data))
    except Exception:
        return empty


class ClaimScreenshot(BaseModel):
    claim_id: UUID
    b64: str
    ext: str


@keyed.post("/claims/screenshot", status_code=204)
def claim_screenshot(body: ClaimScreenshot, conn=Depends(get_conn, scope="function")) -> None:
    """A parent's payment claim's screenshot, sent by the site once the claim is filed (`pii.parent_claim_payment`; the
    site has checked the parent's session and that the claim is theirs). Kept by `claim_files.keep`; a refusal is its
    code with its words, which name no file, family or reference. Nothing of the file or its id is logged."""
    try:
        data = base64.b64decode(body.b64, validate=True)
    except (binascii.Error, ValueError) as no:
        raise HTTPException(status_code=422, detail="the screenshot could not be read") from no
    try:
        claim_files.keep(conn, body.claim_id, data, body.ext)
    except claim_files.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no


class ClaimRef(BaseModel):
    claim_id: UUID


@keyed.post("/claims/screenshot/get")
def claim_screenshot_get(body: ClaimRef, conn=Depends(get_conn, scope="function")) -> Response:
    """A claim's screenshot, for the office's desk (ADR 0280; the site has checked the person's `care` right). 404: no such
    claim, or its file never arrived."""
    try:
        ext, data = claim_files.get(conn, body.claim_id)
    except claim_files.Refused as no:
        raise HTTPException(status_code=no.status, detail=str(no)) from no
    return Response(content=data, media_type=mimetypes.guess_type(f"x{ext}")[0] or "application/octet-stream")


class ReceiptTest(BaseModel):
    receipt_no: str
    email: str


def _parent_mail() -> Mail:
    return Mail.from_env(sender_env="PARENT_MAIL_FROM")


@keyed.post("/receipts/test")
def receipt_test(body: ReceiptTest, conn=Depends(get_conn, scope="function")) -> dict:
    """One receipt emailed as its PDF to a member of staff's own address (ADR 0252), switch or not; the address is not
    kept. → {"sent": null | why it was not sent}. 404: no such receipt."""
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    try:
        why = receipts.send_test(
            conn,
            tenant,
            body.receipt_no.strip(),
            body.email.strip(),
            _parent_mail(),
            os.getenv("PARENT_MAIL_REPLY_TO") or None,
        )
    except LookupError:
        raise HTTPException(404, "No such receipt.") from None
    return {"sent": why}


class ReceiptPreview(BaseModel):
    receipt_no: str
    first: str


@keyed.post("/receipts/preview")
def receipt_preview(body: ReceiptPreview, conn=Depends(get_conn, scope="function")) -> dict:
    """A receipt email's subject, words and attachment name as the parent named would get them; nothing is sent or kept.
    → {subject, text, attachment}. 404: no such receipt."""
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    try:
        return receipts.preview(conn, tenant, body.receipt_no.strip(), body.first.strip()[:60] or "parent")
    except LookupError:
        raise HTTPException(404, "No such receipt.") from None


@keyed.post("/receipts/send")
def receipts_send(conn=Depends(get_conn, scope="function")) -> dict:
    """The next batch of queued receipt emails, now (ADR 0252): the office's press sends the first batch at once and the
    `receipt emails` job the rest. → {sent, failed}; none while config fees.receipt_email is off."""
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    done = receipts.tick(conn, tenant, _parent_mail(), os.getenv("PARENT_MAIL_REPLY_TO") or None)
    conn.commit()
    return done
