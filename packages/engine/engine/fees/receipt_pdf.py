"""A fee receipt as an A5 PDF (ADR 0252): the file a parent gets by email, the same words as the console's receipt.

An official receipt (Nimish 17 Dec): the school's logo and letterhead (config `fees.receipt_header`), and the authorised
signatory's signature (config `fees.receipt_signature`, a transparent PNG kept in the database, never in git or on the
public site). Every figure and word comes from the receipt's row (the view `fee_receipt`, written by the database); this
only lays them out. No model, no network: PyMuPDF's HTML story, built in memory."""

import functools
import html
import io
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from pathlib import Path

import pymupdf

A5 = pymupdf.paper_rect("a5")
MARGIN = 36  # points: half an inch

# the title says what the payment was for (ADR 0296), the same words as the console's (apps/web/lib/fee-services.ts)
TITLES = {
    "school": "SCHOOL FEE RECEIPT",
    "transport": "TRANSPORT RECEIPT",
    "care": "DAYCARE AND CLUBS RECEIPT",
}
FOR = {"school": " for school fees", "transport": " for transport", "care": " for daycare and clubs"}

BASIS_WORDS = "As per school records"  # an earlier payment the school's sheet holds with no date or reference (ADR 0252)

LOGO = Path(__file__).with_name(
    "receipt_logo.svg"
)  # the brand lockup (docs/brand/cornerstone-logo), never recoloured

CSS = """
* { font-family: sans-serif; color: #26241F; }
body { font-size: 9.5pt; }
.head td { vertical-align: top; padding: 0; }
.letter { font-size: 8pt; color: #555; margin: 2pt 0 0 0; }
.kind { font-size: 13pt; font-weight: bold; letter-spacing: 1pt; color: #B8562F; margin: 0; text-align: right; }
.meta { text-align: right; margin: 2pt 0 0 0; }
.rule { border-top: 1.5pt solid #B8562F; margin: 6pt 0 8pt 0; }
.big { font-size: 15pt; font-weight: bold; margin: 0; }
.box { border: 1pt solid #26241F; padding: 6pt; margin: 6pt 0; }
.lines td { padding: 2pt 0; border-bottom: 0.5pt solid #ccc; }
.num { text-align: right; }
.total td { border-top: 1pt solid #26241F; border-bottom: none; font-weight: bold; padding-top: 3pt; }
.note { font-size: 8pt; color: #555; }
.sign td { vertical-align: bottom; padding: 0; }
.signed { text-align: right; }
"""  # loop-allow-color: a printed receipt in the brand's own two colours (terracotta, basalt), not a screen of the console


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
    earlier: bool  # issued after the fact for a payment made before receipts began (ADR 0252)
    issued_on: date
    known_by: date | None = (
        None  # for BASIS_WORDS: the day the school's records held the payment (paid on or before it)
    )
    cancelled: str | None = None  # "reversed 9 Dec 2026", when the receipt no longer stands
    letterhead: tuple[
        str, ...
    ] = ()  # the issuer's legal name, address, PAN...: only what config holds, never made up
    signature: bytes | None = None  # the signatory's PNG
    covers: str | None = None  # school, transport or care (ADR 0296); None on a receipt from before
    signatory: str | None = None  # the signatory's name, shown above "Authorised signatory"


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
        f'<tr><td style="width:70%">{e(x.label)}</td><td class="num" style="width:30%">{rupees(x.amount)}</td></tr>'
        for x in r.lines
    )
    who = (
        f"Received with thanks from {_names(r.received_from)}" if r.received_from else "Received with thanks"
    )
    kids = f" for {_names(r.children)}" if r.children else ""
    late = (
        f'<p class="note">Issued on {day(r.issued_on)} for a payment made before the school began numbering receipts.'
        + (" The school's fee records hold no date or reference for it." if r.mode == BASIS_WORDS else "")
        + "</p>"
        if r.earlier
        else ""
    )
    stamp = f'<p class="big">CANCELLED · {e(r.cancelled)}</p>' if r.cancelled else ""
    letter = "".join(f'<p class="letter">{e(x)}</p>' for x in r.letterhead)
    issuer = r.letterhead[0] if r.letterhead else r.school
    sign = '<img src="signature.png" width="80"/>' if r.signature else '<p style="height:40pt"></p>'
    who_signs = f"<p>{e(r.signatory)}</p>" if r.signatory else ""
    return f"""
<table class="head" style="width:100%"><tr>
<td style="width:58%"><img src="logo.png" width="150"/>{letter}</td>
<td style="width:42%"><p class="kind">{TITLES.get(r.covers or "", "FEE RECEIPT")}</p><p class="meta"><b>{e(r.no)}</b></p><p class="meta">{e(when)}</p></td>
</tr></table>
<div class="rule"></div>
{stamp}
<p>{who}{kids}</p>
<div class="box"><p class="big">{rupees(r.amount)}</p><p>{e(r.words)}</p></div>
<p>Paid by: {e(r.mode)}</p>
<table class="lines" style="width:100%">{rows}<tr class="total"><td style="width:70%">Total</td><td class="num">{rupees(r.amount)}</td></tr></table>
{late}
<table class="sign" style="width:100%"><tr>
<td style="width:40%"></td>
<td style="width:60%" class="signed">{sign}{who_signs}<p><b>Authorised signatory</b></p><p class="note">For {e(issuer)}</p></td>
</tr></table>
"""


@functools.cache
def _logo() -> bytes:
    """The lockup drawn once as a transparent PNG (MuPDF reads the SVG)."""
    with pymupdf.open("svg", LOGO.read_bytes()) as d:
        return d[0].get_pixmap(dpi=200, alpha=True).tobytes("png")


def pdf(r: Receipt) -> bytes:
    """One A5 page (more only if the lines run over), as bytes."""
    files = pymupdf.Archive()
    files.add(_logo(), "logo.png")
    if r.signature:
        files.add(r.signature, "signature.png")
    story = pymupdf.Story(body(r), user_css=CSS, archive=files)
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
