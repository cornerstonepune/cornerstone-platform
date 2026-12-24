"""Receipts for payments made before receipts began, and receipts emailed to parents (ADR 0252).

`earlier` issues (or, dry, lists) the receipts the database owes for older payments, through
internal.fee_receipts_earlier[_dry]; counts only, never a name. `tick` sends queued receipt emails with the receipt as
a PDF (receipt_pdf.py), while config `fees.receipt_email` is on; `send_test` sends one to a member of staff whatever the
switch. The mail sender is passed in (this wing imports no adapter). An address is read from `pii.parent` at the moment
of sending and never kept; a child's first name only through `pii.read_child` (it logs who asked)."""

import base64
from decimal import Decimal

from engine.core import db, settings, templates
from engine.fees import receipt_pdf

BATCH = 25  # emails a minute at most
MAIL_DAY = 1500  # below Workspace's 2,000 a user a day, leaving room for the school's own mail
BY = "engine receipts"

ROUTE = {"transfer": "Transfer", "cheque": "Cheque", "cash": "Cash"}


def earlier(conn, tenant, actor: str, write: bool) -> tuple[dict[str, int], list[tuple[str, str]]]:
    """→ ({receipts, rupees, from_records, with_date, problems}, [(payment id, why skipped)]). Writes only with `write`."""
    fn = "internal.fee_receipts_earlier(%s, %s)" if write else "internal.fee_receipts_earlier_dry(%s)"
    args = (tenant, actor) if write else (tenant,)
    rows = conn.execute(f"select * from {fn}", args).fetchall()
    ok = [r for r in rows if r["problem"] is None]
    counts = {
        "receipts": len(ok),
        "rupees": int(sum(Decimal(r["amount"]) for r in ok)),
        "from_records": sum(1 for r in ok if r["basis"] == "school_records"),
        "with_date": sum(1 for r in ok if r["basis"] is None),
        "problems": len(rows) - len(ok),
    }
    if ok:
        counts["first"] = ok[0]["receipt_no"]
        counts["last"] = ok[-1]["receipt_no"]
    return counts, [(str(r["payment_id"]), r["problem"]) for r in rows if r["problem"]]


def mode(r: dict) -> str:
    if r["basis"] == "school_records":
        return receipt_pdf.BASIS_WORDS
    if r["route"] == "cheque":
        return f"Cheque {r['reference'] or ''}".strip() + (f" · {r['bank']}" if r["bank"] else "")
    word: str = ROUTE.get(r["route"]) or str(r["route"])
    return f"{word} · {r['reference']}" if r["route"] == "transfer" and r["reference"] else word


def receipt(conn, payment_id, by: str = BY) -> receipt_pdf.Receipt:
    """One receipt from the view `fee_receipt`, ready to draw; LookupError when the payment has none."""
    r = conn.execute(
        """select r.*, t.name as school from fee_receipt r join tenant t on t.id = r.tenant_id
           where r.payment_id = %s""",
        (payment_id,),
    ).fetchone()
    if r is None:
        raise LookupError("no receipt for this payment")
    kids: dict[str, str] = {}
    for c in conn.execute(
        "select fc.child_id from family_child fc where fc.family_id = %s", (r["family_id"],)
    ).fetchall():
        kids[str(c["child_id"])] = db.one(
            conn, "select first_name from pii.read_child(%s, %s)", (c["child_id"], by)
        )["first_name"]
    parents = conn.execute(
        """select pp.first_name || ' ' || pp.last_name as name from parent p join pii.parent pp on pp.parent_id = p.id
           where p.family_id = %s order by (lower(btrim(p.relation)) = 'mother') desc, p.created_at, p.id""",
        (r["family_id"],),
    ).fetchall()
    many = (
        len({str(x.get("child_id")) for x in r["receipt_applied"] if x.get("child_id")}) > 1 or len(kids) > 1
    )
    lines = []
    for x in r["receipt_applied"]:
        label = x["label"] + (f" {x['year']}" if x.get("year") else "")
        if many and x.get("child_id") and str(x["child_id"]) in kids:
            label += f" · {kids[str(x['child_id'])]}"
        lines.append(receipt_pdf.Line(label, Decimal(str(x["amount"]))))
    paid_kids = [kids[str(x["child_id"])] for x in r["receipt_applied"] if str(x.get("child_id")) in kids]
    cancelled = None
    if r["status"] == "cancelled":
        on = r["cancelled_on"]
        cancelled = ("cheque bounced" if r["cancelled_why"] == "bounced" else "reversed") + (
            f" {receipt_pdf.day(on)}" if on else ""
        )
    return receipt_pdf.Receipt(
        school=r["school"],
        no=r["receipt_no"],
        paid_on=r["paid_on"],
        amount=Decimal(r["amount"]),
        words=r["receipt_words"],
        mode=mode(r),
        lines=tuple(lines),
        received_from=tuple(p["name"] for p in parents),
        children=tuple(dict.fromkeys(paid_kids or sorted(kids.values()))),
        earlier=r["receipt_no"].split("/")[-1].startswith("E"),
        issued_on=r["issued_at"].date(),
        known_by=r["known_by"],
        cancelled=cancelled,
        covers=r["covers"],
        **_official(conn, r["tenant_id"]),
    )


def _official(conn, tenant) -> dict:
    """The letterhead and the signature an official receipt carries (Nimish 17 Dec), from config: `fees.receipt_header`
    {"lines": [legal name, address, PAN...]} and `fees.receipt_signature` {"png": base64, "name": signatory}. What config
    does not hold is left off the receipt, never made up."""
    head = settings.config(conn, "fees.receipt_header", tenant=tenant) or {}
    sig = settings.config(conn, "fees.receipt_signature", tenant=tenant) or {}
    png = sig.get("png") if isinstance(sig, dict) else None
    lines = head.get("lines") if isinstance(head, dict) else None
    return {
        "letterhead": tuple(str(x) for x in lines if x) if isinstance(lines, list) else (),
        "signature": base64.b64decode(png) if isinstance(png, str) and png else None,
        "signatory": (sig.get("name") or None) if isinstance(sig, dict) else None,
    }


def email_words(r: receipt_pdf.Receipt, first: str, template: dict | None = None) -> tuple[str, str]:
    """→ (subject, plain words) of a receipt's email from its template (ADR 0258: the school's own, else the seeded
    words); the receipt itself is the attached PDF. `when` is the receipt's own words, never the template's."""
    when = (
        f"received on or before {receipt_pdf.day(r.known_by or r.issued_on)}, as per school records"
        if r.mode == receipt_pdf.BASIS_WORDS
        else f"received on {receipt_pdf.day(r.paid_on)}"
    )
    values = {
        "first": first,
        "receipt": r.no,
        "amount": receipt_pdf.rupees(r.amount) + receipt_pdf.FOR.get(r.covers or "", ""),
        "when": when,
        "school": r.school,
    }
    subject, text = templates.render(template or templates.seeded("fee_receipt.email"), values)
    return subject or "", text


def preview(conn, tenant, receipt_no: str, first: str) -> dict[str, str]:
    """What a parent's receipt email says, before anyone sends it (Nimish 18 Dec: never send unseen) → {subject, text,
    attachment}: the very words `_send` uses. LookupError: no such receipt."""
    got = db.one(
        conn,
        "select payment_id from fee_receipt where tenant_id = %s and receipt_no = %s",
        (tenant, receipt_no),
    )
    if got is None:
        raise LookupError("no such receipt")
    r = receipt(conn, got["payment_id"])
    subject, text = email_words(r, first, templates.get(conn, "fee_receipt.email", tenant))
    return {"subject": subject, "text": text, "attachment": "Receipt-" + r.no.replace("/", "-") + ".pdf"}


def _send(mail, conn, payment_id, to: str, first: str, reply_to: str | None) -> str | None:
    r = receipt(conn, payment_id)
    subject, text = email_words(r, first, templates.get(conn, "fee_receipt.email"))
    name = "Receipt-" + r.no.replace("/", "-") + ".pdf"
    return mail.send_one(to, subject, text, None, (name, "application/pdf", receipt_pdf.pdf(r)), reply_to)


def send_test(conn, tenant, receipt_no: str, email: str, mail, reply_to: str | None = None) -> str | None:
    """One receipt to a member of staff's own address, whatever the switch → None when sent, else why."""
    r = db.one(
        conn,
        "select payment_id from fee_receipt where tenant_id = %s and receipt_no = %s",
        (tenant, receipt_no),
    )
    if r is None:
        raise LookupError("no such receipt")
    return _send(mail, conn, r["payment_id"], email, "colleague", reply_to)


def email_on(conn, tenant) -> bool:
    got = settings.config(conn, "fees.receipt_email", tenant=tenant)
    return isinstance(got, dict) and got.get("on") is True


def tick(conn, tenant, mail, reply_to: str | None = None, commit: bool = True) -> dict[str, int]:
    """Up to BATCH queued receipt emails, within the day's cap, while the switch is on → {sent, failed}."""
    done = {"sent": 0, "failed": 0}
    if not mail.configured or not email_on(conn, tenant):
        return done
    room = min(
        BATCH,
        MAIL_DAY
        - db.one(
            conn,
            """select count(*)::int as n from fee_receipt_send where tenant_id = %s and channel = 'email'
               and state = 'sent' and sent_at > now() - interval '24 hours'""",
            (tenant,),
        )["n"],
    )
    if room <= 0:
        return done
    for q in conn.execute(
        """select s.id, s.payment_id, pp.email, pp.first_name from fee_receipt_send s
           join pii.parent pp on pp.parent_id = s.parent_id
           where s.tenant_id = %s and s.channel = 'email' and s.state = 'queued' order by s.created_at limit %s""",
        (tenant, room),
    ).fetchall():
        email = (q["email"] or "").strip()
        try:
            why = (
                _send(mail, conn, q["payment_id"], email, q["first_name"], reply_to)
                if email
                else "no email address"
            )
        except LookupError:
            why = "the receipt is gone"
        conn.execute(
            """update fee_receipt_send set state = %s, error = %s, sent_at = case when %s then now() end,
               updated_at = now() where id = %s""",
            ("failed" if why else "sent", why, why is None, q["id"]),
        )
        done["failed" if why else "sent"] += 1
        if commit:  # each send is a fact the moment it happens: a crash never sends it twice
            conn.commit()
    return done
