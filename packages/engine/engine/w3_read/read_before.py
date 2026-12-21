"""A paper sent again is read only where it was not read before (Nimish, 21 Dec 2026: "whoever is checked, all the
children that were properly read get skipped, and only the children whose paper were not read properly, the system
tries to reread them"). A teacher whose scan left some pages unread scans the stack, or only those pages, again: a
page of a child's paper whose every question already has a live answer, read from another file, is not read again —
no second reading of the same answers, no second model call. A page read badly is fixed where answers are checked,
never by reading it twice. The same file sent again under another name is the earlier file (`same_file`)."""

from pathlib import Path

WHY = "already read from an earlier scan: not read again (a misread answer is fixed on Check)"


def pages(conn, scan, qr: str | None, by_key: dict) -> set[int]:
    """The pages of the paper printed as `qr` whose every question has a live answer read from another file — any
    file but `scan`'s own copies (the folders they are cut into). A copy with no code of its own (`qr` None) is never
    matched to a reading: whose it is was said by a person, for this file only."""
    if not qr:
        return set()
    from engine.w3_read.copies import CUT, WAS_CUT, _home  # where `copies` cuts this scan's copies

    own = [_home(d / Path(scan).stem) for d in (CUT, WAS_CUT)]
    held = {
        str(r["item_id"])
        for r in conn.execute(
            "select distinct r.item_id from capture c join sheet_instance si on si.id = c.sheet_instance_id"
            " join item_result r on r.capture_id = c.id where si.qr_code = %s and c.superseded_by is null"
            " and not (c.path like any(%s))",
            (qr, [f"{o}/%" for o in own]),
        )
    }
    on: dict[int, list[str]] = {}
    for it in by_key.values():
        on.setdefault(it["spec"]["page"], []).append(str(it["id"]))
    return {p for p, ids in on.items() if held.issuperset(ids)} if held else set()


def fresh(conn, scan, qr: str | None, by_key: dict, where):
    """(`where` without the pages of the paper read from another file, those pages)."""
    before = pages(conn, scan, qr, by_key)
    return left(where, before), before


def left(where, before: set[int]):
    """`where` (`copies.Where`) without the pages read before: their photographs are not read, and a page in the
    file twice that was read before is not said twice either."""
    if not before:
        return where
    keep = [(f, p) for f, p in zip(where.read, where.placed, strict=True) if p not in before]
    return where._replace(
        read=[f for f, _ in keep],
        placed=[p for _, p in keep],
        twice=[t for t in where.twice if t["page"] not in before],
    )


def skipped_as_read(row: dict) -> dict:
    """The line of a copy every page of which was read from another file."""
    return {**row, "skipped": True, "already": True, "why": WHY}
