"""A fee receipt as an A5 PDF (ADR 0251): the file a parent gets by email, the same words as the console's receipt.

Every figure and word comes from the receipt's row (the view `fee_receipt`, written by the database); this only lays them
out. No model, no network: PyMuPDF's HTML story, built in memory."""

import html
import io
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

import pymupdf

A5 = pymupdf.paper_rect("a5")
MARGIN = 36  # points: half an inch

BASIS_WORDS = "As per school records"  # an earlier payment the school's sheet holds with no date or reference (ADR 0251)

CSS = """
* { font-family: sans-serif; color: #000; }
body { font-size: 10pt; }
h1 { font-size: 15pt; margin: 0; }
.kind { font-weight: bold; margin: 4pt 0 0 0; }
.big { font-size: 16pt; font-weight: bold; margin: 0; }
.box { border: 1.5pt solid #000; padding: 6pt; margin: 6pt 0; }
td { padding: 1.5pt 0; }
.num { text-align: right; }
.total td { border-top: 1pt solid #000; font-weight: bold; padding-top: 3pt; }
.note { font-size: 8.5pt; }
.sign { text-align: right; margin-top: 18pt; }
"""  # loop-allow-color: a printed receipt is black on white, not a screen of the console


@dataclass(frozen=True)
class Line:
    label: str
    amount: Decimal


@dataclass(frozen=True)
class Receipt:
    school: str
    no: str
    paid_on: date
    amount: Decimal
    words: str
    mode: str  # "Transfer · S40862095", "Cheque 000123 · HDFC", "Cash", or BASIS_WORDS
    lines: tuple[Line, ...]
    received_from: tuple[str, ...]  # parents' full names
    children: tuple[str, ...]  # children's first names
    earlier: bool  # issued after the fact for a payment made before receipts began (ADR 0251)
    issued_on: date
    known_by: date | None = (
        None  # for BASIS_WORDS: the day the school's records held the payment (paid on or before it)
    )
    cancelled: str | None = None  # "reversed 9 Dec 2026", when the receipt no longer stands


def rupees(n: Decimal) -> str:
    """₹1,23,456.00: Indian grouping, always two decimals (as the console's `rupees`)."""
    neg, n = n < 0, abs(n).quantize(Decimal("0.01"))
    whole, paise = f"{n:.2f}".split(".")
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    if head:
        groups.insert(0, head)
    return ("-" if neg else "") + "₹" + ",".join([*groups, tail]) + "." + paise


def day(d: date) -> str:
    return f"{d.day} {d:%b %Y}"


def _names(xs: tuple[str, ...]) -> str:
    xs = tuple(html.escape(x) for x in xs if x)
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1] if xs else ""


def body(r: Receipt) -> str:
    """The receipt as the HTML the PDF is drawn from."""
    e = html.escape
    when = (
        f"Received on or before {day(r.known_by or r.issued_on)}"
        if r.mode == BASIS_WORDS
        else f"Received on {day(r.paid_on)}"
    )
    rows = "".join(
        f'<tr><td style="width:75%">{e(x.label)}</td><td class="num" style="width:25%">{rupees(x.amount)}</td></tr>'
        for x in r.lines
    )
    who = f"Received from {_names(r.received_from)}" if r.received_from else "Received"
    kids = f" for {_names(r.children)}" if r.children else ""
    late = (
        f'<p class="note">Issued on {day(r.issued_on)} for a payment made before the school began numbering receipts.'
        + (" The school's fee records hold no date or reference for it." if r.mode == BASIS_WORDS else "")
        + "</p>"
        if r.earlier
        else ""
    )
    stamp = f'<p class="big">CANCELLED · {e(r.cancelled)}</p>' if r.cancelled else ""
    return f"""
<h1>{e(r.school)}</h1>
<p class="kind">FEE RECEIPT {e(r.no)}</p>
<p>{e(when)}</p>
{stamp}
<p>{who}{kids}</p>
<div class="box"><p class="big">{rupees(r.amount)}</p><p>{e(r.words)}</p></div>
<p>{e(r.mode)}</p>
<table style="width:100%">{rows}<tr class="total"><td>Total</td><td class="num">{rupees(r.amount)}</td></tr></table>
{late}
<p class="sign">For {e(r.school)}</p>
<p class="note sign">This is a computer-made receipt and needs no signature.</p>
"""


def pdf(r: Receipt) -> bytes:
    """One A5 page (more only if the lines run over), as bytes."""
    story = pymupdf.Story(body(r), user_css=CSS)
    buf = io.BytesIO()
    writer = pymupdf.DocumentWriter(buf)
    where = A5 + (MARGIN, MARGIN, -MARGIN, -MARGIN)
    more = True
    while more:
        dev = writer.begin_page(A5)
        more, _ = story.place(where)
        story.draw(dev)
        writer.end_page()
    writer.close()
    return buf.getvalue()
