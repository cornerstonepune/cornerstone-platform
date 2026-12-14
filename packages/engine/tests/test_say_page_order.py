"""ADR 0226: where the engine could not tell which page of a child's paper each photograph is, a person says, and the
file is read again with the pages where they said. Live 2026-12-14: four G1 papers in one phone-gallery PDF stayed
unread for a week, "which pages of CS… these are could not be told apart", with nothing a teacher could do."""

import uuid

import pytest

from engine.w3_read import copies, inbox, page_order
from tests import test_copies
from tests.test_a_scan_read_whole import _live, _printed
from tests.test_copies import stand_in_reader
from tests.test_no_guessed_pages import _run
from tests.test_sorting import _scanned

conn, worksheet = test_copies.conn, test_copies.worksheet


def test_a_copys_photographs_are_read_as_the_pages_a_person_said(conn, worksheet, tmp_path, monkeypatch):
    kids, page, n, ids = _printed(conn, worksheet, tmp_path, ["91", "92"])
    stand_in_reader(conn, ids, monkeypatch)
    scan = _scanned([*page[:n]], tmp_path / "said.pdf")
    code = copies.read(conn, scan, "", None, "test")[0]["code"]

    # the person names every photograph its own page: the copy is read whole, its pages where they said
    got = copies.read(
        conn, scan, "", None, "test", again=True, ordered=lambda: {code: {f: f for f in range(1, n + 1)}}
    )
    assert (got[0]["child_id"], got[0]["missing"], got[0].get("skipped")) == (kids[0], [], None)
    assert _live(conn, kids[0]) == len(ids)


def test_a_photograph_said_to_be_no_page_is_read_by_nobody():
    assert page_order.placed([4, 5, 6], {4: 2, 5: 0, 6: 1}, 3) == ([6, 4], [1, 2], [])
    assert page_order.placed([4, 5, 6], {4: 0, 5: 0, 6: 9}, 3) is None, "no page of the paper named: not read"
    assert page_order.placed([4, 5, 6], {4: 1, 5: 1, 6: 2}, 3) == (
        [5, 6],
        [1, 2],
        [{"page": 1, "file_pages": [4, 5]}],
    ), "the later of two photographs of a page is read"


def test_the_order_is_said_only_for_a_copy_that_waits_for_it(conn, tmp_path, monkeypatch):
    monkeypatch.setattr(inbox, "INBOX", tmp_path)
    (tmp_path / "u226.pdf").write_bytes(b"%PDF-1.4")
    kid = str(uuid.uuid4())
    lines = [
        {"copy": 1, "pages": [1, 2, 3], "code": "CS226001", "child_id": kid, "by_code": True, "answers": 0,
         "skipped": True, "unplaced": True, "of": 4, "why": "which pages of CS226001 these are could not be told apart"},
        {"copy": 2, "pages": [4], "code": "CS226002", "child_id": str(uuid.uuid4()), "by_code": True, "answers": 5},
    ]  # fmt: skip
    run = _run(conn, lines, file="u226.pdf")

    with pytest.raises(inbox.Refused, match="no paper in this file waits"):
        page_order.say(conn, run, "CS226002", {4: 1}, "educator@school")
    with pytest.raises(inbox.Refused, match="say which page each photo"):
        page_order.say(conn, run, "CS226001", {1: 1, 2: 2}, "educator@school")
    with pytest.raises(inbox.Refused, match="from 1 to 4"):
        page_order.say(conn, run, "CS226001", {1: 1, 2: 2, 3: 5}, "educator@school")
    assert (
        page_order.say(conn, run, "CS226001", {1: 3, 2: 0, 3: 1}, "educator@school") == tmp_path / "u226.pdf"
    )
    assert conn.execute("select status from flow_run where id = %s", (run,)).fetchone()["status"] == "running"
    assert page_order.said(conn, "u226.pdf") == {"CS226001": {1: 3, 2: 0, 3: 1}}
    with pytest.raises(inbox.Refused, match="still being read"):
        page_order.say(conn, run, "CS226001", {1: 1, 2: 2, 3: 3}, "educator@school")
