"""W2/N7 — the teacher approves a pack, and only then does it print as one.

A pack is every paper made for one class, one week and one purpose — class practice, class assessment, or
the children's own next papers sent home (`focus`) — with its spares. The engine makes it; a person
approves it in their name; the pack PDF is the approved papers exactly as each was rendered, in handout
order (roll order, spares last), merged. Nothing here draws a page again: what prints is what was made.
"""

from pathlib import Path

import pymupdf

from engine.core import weeks
from engine.w2_print import given, hold, shelf

# The papers in one pack. A paper handed out from the library, or a child's next paper, knows its own week,
# class and purpose; a paper generated before step 7 is found, as it always was, through its template's week, and only
# for the class it, or its child, is of: never another class's, whose spares and copies the template alone does not tell.
_IN_PACK = (
    "((si.week = %(week)s and si.section = %(section)s and si.kind = %(kind)s)"
    " or (si.sheet_template_id in ("
    "   select st.id from sheet_template st left join child_now c on c.id = st.child_id"
    "   where st.source = 'generated' and st.week = %(week)s and (c.section = %(section)s or st.child_id is null))"
    " and coalesce(si.kind, %(kind)s) = %(kind)s and coalesce(si.section, (select cn.section from child_now cn"
    " where cn.id = si.child_id), %(section)s) = %(section)s))"
)


def approve(conn, section: str, week: str, kind: str = "practice", by: str = "") -> dict:
    """A person says the pack may be printed, and their name goes on every paper in it.

    One tap for a class: the teacher's attention is the scarcest thing in the school, so this is per pack
    and not per sheet. The database refuses a printed sheet with no approver
    (`sheet_instance_printed_needs_approver`), which is what makes this a gate and not a label.
    """
    if not by:
        raise ValueError("an approval must name a person — that is the whole point of it")
    pack = {"week": weeks.day(week), "section": section, "kind": kind}
    waiting = f"si.print_status = 'new' and {_IN_PACK}"
    seen = conn.execute(f"select si.qr_code as qr from sheet_instance si where {waiting}", pack).fetchall()
    # the copies as they stood when the educator asked: one changed while this waited is no longer the one they saw
    hold.to_change(conn, [r["qr"] for r in seen])
    # no wait for a scan being read of one of them: refused (`api.app`), and the reading goes on
    conn.execute(
        "select 1 from sheet_instance where qr_code = any(%s) order by id for no key update nowait",
        ([r["qr"] for r in seen],),
    )
    rows = conn.execute(
        "update sheet_instance si set print_status = 'printed', printed_at = now(),"
        " approved_by = %(by)s, approved_at = now(), updated_at = now()"
        f" where {waiting} and si.qr_code = any(%(seen)s)"
        " returning si.qr_code, si.child_id, si.tenant_id,"
        " (select t.item_ids from sheet_template t where t.id = si.sheet_template_id) as item_ids",
        {**pack, "by": by, "seen": [r["qr"] for r in seen]},
    ).fetchall()
    # each child is given their questions, as `edit_paper.approve` records for one copy; one order, so two packs wait
    for r in sorted((r for r in rows if r["child_id"]), key=lambda r: str(r["child_id"])):
        shelf.seen_by(conn, r["tenant_id"], r["child_id"], week, r["item_ids"])
    return {
        "section": section,
        "week": week,
        "kind": kind,
        "approved_by": by,
        "sheets": len(rows),
        "named": sum(1 for r in rows if r["child_id"]),
        "spares": sum(1 for r in rows if not r["child_id"]),
        "qr_codes": [r["qr_code"] for r in rows],
    }


def papers(conn, section: str, week: str, kind: str) -> list[dict]:
    """The pack in handout order: each child's paper by roll number, then the spares."""
    return conn.execute(
        "select si.qr_code, si.child_id, c.roll_no, si.print_status, si.approved_by, si.pdf_path"
        " from sheet_instance si left join child_now c on c.id = si.child_id"
        f" where si.print_status <> 'void' and {_IN_PACK}"
        " order by si.child_id is null,"
        "   roll_order(c.roll_no), c.roll_no, si.qr_code",
        {"week": weeks.or_none(week), "section": section, "kind": kind},  # a label that is no week: no papers
    ).fetchall()


def pdf(conn, section: str, week: str, kind: str, outdir: Path, by: str = "") -> Path:
    """The approved pack as one PDF; from then on its papers are printed (`given.print_opened`), by `by`. Refuses, in
    words, a pack still waiting for a teacher or one whose papers were never rendered — a pack with a hole in it is
    not the pack."""
    rows = papers(conn, section, week, kind)
    if not rows:
        raise LookupError(f"no papers for {section} · {week} · {kind}")
    waiting = [r["qr_code"] for r in rows if r["print_status"] == "new"]
    if waiting:
        raise PermissionError(
            f"{len(waiting)} papers in this pack wait for a teacher's approval; nothing prints before"
        )
    out = merged(rows, Path(outdir) / f"{section}-{week}-{kind}.pdf")
    given.print_opened(conn, [r["qr_code"] for r in rows], by)
    return out


def merged(rows, out: Path) -> Path:
    """Rendered papers (`qr_code`, `pdf_path`), one after another, as one PDF. Refuses, naming them, papers never
    rendered on this machine: a batch with a hole in it is not the batch. A pack and the maker's papers share it."""
    missing = [r["qr_code"] for r in rows if not r["pdf_path"] or not Path(r["pdf_path"]).exists()]
    if missing:
        raise FileNotFoundError(f"not rendered on this machine: {', '.join(missing)}")
    return merge([r["pdf_path"] for r in rows], out)


def merge(pdfs: list, out: Path) -> Path:
    """Papers as printed, one after another, as one PDF."""
    out.parent.mkdir(parents=True, exist_ok=True)
    with pymupdf.open() as merged:
        for path in pdfs:
            with pymupdf.open(path) as one:
                merged.insert_pdf(one)
        merged.save(out)
    return out
