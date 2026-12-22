"""A paper sent again is read only where it was not read before (Nimish, 21 Dec 2026, Neha's scan: some pages came out
unread and sending the file again was refused). `read_before`: a page of a child's paper whose every question already
has a live answer from another file is not read again; `same_file`: the same bytes under another name go back under
the earlier file's name, so they are read as that file (its read copies kept, a person's words on its pages standing).

Copies are printed for two children as the site prints them; the reader is stood in (`test_copies`)."""

import uuid

from engine.w3_read import copies, inbox, read_before, same_file
from tests import test_copies
from tests.test_a_scan_read_whole import _live, _printed
from tests.test_copies import stand_in_reader
from tests.test_sorting import _scanned
from tests.test_upload_any_papers import _start_db

conn, worksheet = test_copies.conn, test_copies.worksheet


def _readings(conn, child):
    """How many live readings (captures) the child's paper has."""
    return conn.execute(
        "select count(*) as n from capture c join sheet_instance si on si.id = c.sheet_instance_id"
        " where si.child_id = %s and c.superseded_by is null",
        (child,),
    ).fetchone()["n"]


def test_a_new_scan_reads_only_the_pages_not_read_before_and_skips_a_paper_read_whole(
    conn, worksheet, tmp_path, monkeypatch
):
    kids, page, n, ids = _printed(conn, worksheet, tmp_path, ["71", "72"])
    stand_in_reader(conn, ids, monkeypatch)
    # the first scan: the first child's first page did not come out; the second child's paper is whole
    first = copies.read(conn, _scanned([*page[1:n], *page[n:]], tmp_path / "first.pdf"), "", [], "test")
    assert (first[0]["child_id"], first[0]["missing"]) == (kids[0], [1])
    assert _live(conn, kids[1]) == len(ids)
    half = _live(conn, kids[0])
    assert 0 < half < len(ids)

    # the whole stack scanned again
    again = copies.read(conn, _scanned(page[: 2 * n], tmp_path / "again.pdf"), "", [], "test")
    one, two = again
    assert one["child_id"] == kids[0] and not one.get("skipped")
    assert one["missing"] == [] and one["lacks"] == [], "pages read before are not said missing"
    assert one["answers"] == len(ids) - half, "only the page not read before is read"
    assert (two["child_id"], two["skipped"], two["already"], two["why"]) == (
        kids[1],
        True,
        True,
        read_before.WHY,
    )
    assert [_live(conn, k) for k in kids] == [len(ids)] * 2, "every answer once, none twice"
    assert (_readings(conn, kids[0]), _readings(conn, kids[1])) == (2, 1)


def test_the_same_file_read_again_under_its_own_name_is_not_kept_from_itself(
    conn, worksheet, tmp_path, monkeypatch
):
    kids, page, n, ids = _printed(conn, worksheet, tmp_path, ["73", "74"])
    stand_in_reader(conn, ids, monkeypatch)
    scan = _scanned(page[: 2 * n], tmp_path / "own.pdf")
    copies.read(conn, scan, "", [], "test")
    # Read again (a better reader) reads the file's own copies afresh: its own reading is not "from an earlier scan"
    got = copies.read(conn, scan, "", [], "test", again=True)
    assert [(c["child_id"], c.get("skipped", False)) for c in got] == [(kids[0], False), (kids[1], False)]
    assert [_live(conn, k) for k in kids] == [len(ids)] * 2


def test_the_same_bytes_under_another_name_go_back_under_the_first_name(conn, tmp_path, monkeypatch):
    tenant = _start_db(conn, monkeypatch)
    monkeypatch.setattr(inbox, "INBOX", tmp_path)
    data = b"%PDF-1.4 sent again " + uuid.uuid4().bytes
    first = tmp_path / "PDF Gallery_20261221_104954 (1).pdf"
    first.write_bytes(data)
    run = inbox.start(tenant, first, "educator@school", pages=33)
    conn.execute("update flow_run set status = 'ok' where id = %s", (run,))

    sent = tmp_path / "PDF Gallery_20261221_104954.pdf"
    sent.write_bytes(data)
    again, back = same_file.start(tenant, sent, "educator@school", 33)
    assert again != run, "a run of its own, of the earlier file: no refusal"
    assert back == first and back.read_bytes() == data and not sent.exists()
    assert conn.execute("select result ->> 'file' as f from flow_run where id = %s", (again,)).fetchone()[
        "f"
    ] == (first.name)

    other = tmp_path / "rescan.pdf"
    other.write_bytes(data + b"x")
    assert same_file.as_before(tenant, other) == other, "a new scan is a file of its own"
