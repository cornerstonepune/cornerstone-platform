"""ADR 0184 (SO-upload-papers): any papers go in at once, and each page finds its assessment and child by its code.

Nimish, 8 Dec 2026: "The educator can upload any file. The system should be reading the QR code or the sequence
alphanumeric code … and then automatically attaching it to the relevant assessment." The sorting by code was already
there (`sorting`, `copies`); what this adds is tested here:
- a person places a waiting page by a code: one they read on the page, or the code of a copy they pick, even a copy
  whose other pages are not in the file (`inbox.give(..., code=)`, `inbox.given_codes`, `copies.read(codes=)`);
- a person sets a page aside as not a paper page: it stops waiting and is never read (`skip=True`, `inbox.set_aside`,
  `copies.read(set_aside=)`);
- each copy line says how its pages were placed: `printed` (from the code in words), `typed` (a person's code);
- the same file is read once, under any name (`inbox.start` keeps `result.sha256`).
Copies are printed for two children as the site prints them; the reader is stood in (`test_copies`).
"""

import json
import uuid

import pytest

from engine.w3_read import copies, inbox
from tests import test_copies
from tests.test_a_scan_read_whole import _live, _printed
from tests.test_copies import stand_in_reader
from tests.test_no_guessed_pages import _covered
from tests.test_sorting import _scanned

conn, worksheet = test_copies.conn, test_copies.worksheet


def _run(conn, copies_, status="ok", file="adr184.pdf"):
    tenant = conn.execute("select id from tenant limit 1").fetchone()["id"]
    return str(
        conn.execute(
            "insert into flow_run (tenant_id, flow, trigger, status, result) values (%s, 'read-scan', %s, %s, %s)"
            " returning id",
            (
                tenant,
                f"educator@school: {file}",
                status,
                json.dumps({"pages": 3, "file": file, "copies": copies_}),
            ),
        ).fetchone()["id"]
    )


def _waiting(page=3):
    """A file's run whose page `page` had no code read on it: nobody's, waiting."""
    return [
        {"copy": 1, "pages": [page], "code": "?", "child_id": None, "answers": 0, "skipped": True,
         "why": "no code could be read on the page", "no_code": [page]},
    ]  # fmt: skip


def _codes(conn, kids):
    """{child: the code printed on their copy}."""
    return {
        r["child_id"]: r["qr_code"]
        for r in conn.execute(
            "select child_id, qr_code from sheet_instance where child_id = any(%s::uuid[])",
            ([str(k) for k in kids],),
        )
    }


def test_a_page_is_placed_by_the_code_a_person_reads_on_it_misread_letters_folded(
    conn, worksheet, tmp_path, monkeypatch
):
    kids, _, _, _ = _printed(conn, worksheet, tmp_path, ["91", "92"])
    code = _codes(conn, kids)[kids[0]]
    monkeypatch.setattr(inbox, "INBOX", tmp_path)
    (tmp_path / "adr184.pdf").write_bytes(b"%PDF-1.4")
    run = _run(conn, _waiting())

    # as a person types it: lower case, a space, an O for a 0 and an S for a 5 are all the same code
    typed = f"cs {code[2:]}".lower().replace("0", "o").replace("5", "s")
    assert inbox.give(conn, run, 3, None, "educator@school", code=typed) == tmp_path / "adr184.pdf"
    row = conn.execute("select status, result from flow_run where id = %s", (run,)).fetchone()
    assert row["status"] == "running", "read again now, the page carrying that code"
    assert [(g["page"], g["code"], g["by"]) for g in row["result"]["given"]] == [(3, code, "educator@school")]
    assert inbox.given_codes(conn, "adr184.pdf") == {3: code}
    assert inbox.given(conn, "adr184.pdf") == {}, "a code given is not a child given"


def test_a_code_the_school_never_printed_is_refused_in_words_and_the_page_keeps_waiting(
    conn, tmp_path, monkeypatch
):
    monkeypatch.setattr(inbox, "INBOX", tmp_path)
    (tmp_path / "adr184.pdf").write_bytes(b"%PDF-1.4")
    run = _run(conn, _waiting())
    with pytest.raises(inbox.Refused, match="CS000123 is not a code the school printed") as no:
        inbox.give(conn, run, 3, None, "educator@school", code="CS000123")
    assert no.value.status == 409
    assert conn.execute("select status from flow_run where id = %s", (run,)).fetchone()["status"] == "ok"


def test_a_page_is_given_one_way_only(conn, tmp_path, monkeypatch):
    monkeypatch.setattr(inbox, "INBOX", tmp_path)
    run = _run(conn, _waiting())
    for ways in ({"code": "CS00AAAA", "skip": True}, {}):
        with pytest.raises(inbox.Refused, match="say one thing about the page") as no:
            inbox.give(conn, run, 3, str(uuid.uuid4()) if not ways else None, "educator@school", **ways)
        assert no.value.status == 400
    with pytest.raises(inbox.Refused, match="say one thing about the page"):
        inbox.give(conn, run, 3, str(uuid.uuid4()), "educator@school", skip=True)


def test_a_page_set_aside_stops_waiting_and_nothing_is_read_again(conn, tmp_path, monkeypatch):
    monkeypatch.setattr(inbox, "INBOX", tmp_path)  # the file itself is not needed: nothing is read
    run = _run(conn, _waiting())

    assert inbox.give(conn, run, 3, None, "educator@school", skip=True) is None
    row = conn.execute("select status, result from flow_run where id = %s", (run,)).fetchone()
    assert row["status"] == "ok", "nothing is read again for a page set aside"
    assert [(g["page"], g.get("skip"), g["by"]) for g in row["result"]["given"]] == [
        (3, True, "educator@school")
    ]
    assert inbox.set_aside(conn, "adr184.pdf") == {3}
    with pytest.raises(inbox.Refused, match="page 3 of this file is not one waiting"):
        inbox.give(conn, run, 3, None, "educator@school", skip=True)


def _first_page_hidden(conn, worksheet, tmp_path, monkeypatch, rolls):
    kids, page, n, ids = _printed(conn, worksheet, tmp_path, rolls)
    stand_in_reader(conn, ids, monkeypatch)
    hidden = _covered(page[0], tmp_path / "covered.pdf")
    return kids, page, n, ids, hidden


def test_a_page_given_a_code_joins_its_childs_paper_even_when_the_rest_came_in_another_file(
    conn, worksheet, tmp_path, monkeypatch
):
    kids, page, n, ids, hidden = _first_page_hidden(conn, worksheet, tmp_path, monkeypatch, ["93", "94"])
    code = _codes(conn, kids)[kids[0]]
    # the first child's first page alone in a file of its own, its code covered, beside the second child's copy
    scan = _scanned([hidden, *page[n : 2 * n]], tmp_path / "alone.pdf")

    got = copies.read(conn, scan, "", None, "test", codes={1: code})
    first = next(c for c in got if c["child_id"] == kids[0])
    assert (first["pages"], first["typed"], first["no_code"]) == ([1], [1], [])
    assert first["template_id"] == str(
        conn.execute("select sheet_template_id from sheet_instance where qr_code = %s", (code,)).fetchone()[
            "sheet_template_id"
        ]
    ), "each copy line names the assessment's template it was read for"
    assert all(not c["no_code"] for c in got), "no page waits"


def test_a_page_set_aside_is_not_read_and_does_not_wait(conn, worksheet, tmp_path, monkeypatch):
    kids, page, n, ids, hidden = _first_page_hidden(conn, worksheet, tmp_path, monkeypatch, ["95", "96"])
    scan = _scanned([hidden, *page[1 : 2 * n]], tmp_path / "aside.pdf")

    got = copies.read(conn, scan, "", None, "test", set_aside={1})
    alone = got[0]
    assert (alone["pages"], alone["child_id"], alone["no_code"], alone["skipped"]) == ([1], None, [], True)
    assert alone["why"] == "set aside by a person: not a paper page"
    assert _live(conn, kids[1]) == len(ids), "the other papers are read as ever"


def test_a_code_read_from_the_printed_words_is_said_on_the_copy(conn, worksheet, tmp_path, monkeypatch):
    kids, page, n, ids, hidden = _first_page_hidden(conn, worksheet, tmp_path, monkeypatch, ["97", "98"])
    code = _codes(conn, kids)[kids[0]]
    scan = _scanned([hidden, *page[1:n]], tmp_path / "printed.pdf")

    # the QR is gone; the reader of a page's words (stood in) reads the code printed under it
    got = copies.read(conn, scan, "", None, "test", read_text=lambda img: [f"Code {code}"])
    assert [(c["child_id"], c["pages"], c["printed"], c["typed"]) for c in got] == [
        (kids[0], list(range(1, n + 1)), [1], [])
    ]


def _start_db(conn, monkeypatch):
    """`inbox.start` on the test's own connection, so its rows roll back with the test."""

    class Same:
        def __enter__(self):
            return conn

        def __exit__(self, *a):
            return False

    monkeypatch.setattr(inbox.db, "connect", lambda *a, **k: Same())
    return conn.execute("select id from tenant limit 1").fetchone()["id"]


def test_the_same_file_is_read_once_under_any_name(conn, tmp_path, monkeypatch):
    tenant = _start_db(conn, monkeypatch)
    data = b"%PDF-1.4 adr184 " + uuid.uuid4().bytes
    first, renamed, other = tmp_path / "Gr3 maths.pdf", tmp_path / "IMG_4412.pdf", tmp_path / "other.pdf"
    first.write_bytes(data)
    renamed.write_bytes(data)
    other.write_bytes(data + b"x")

    run = inbox.start(tenant, first, "educator@school", pages=2)
    result = conn.execute("select result from flow_run where id = %s", (run,)).fetchone()["result"]
    assert len(result["sha256"]) == 64
    conn.execute("update flow_run set status = 'ok' where id = %s", (run,))

    with pytest.raises(
        inbox.Refused, match=r"this file was already read on .* as Gr3 maths\.pdf: nothing is read twice"
    ) as no:
        inbox.start(tenant, renamed, "educator@school", pages=2)
    assert no.value.status == 409
    assert inbox.start(tenant, other, "educator@school", pages=2), "a different file is read"
    assert inbox.start(tenant, first, "educator@school", pages=2, of_run=run), "Read again reads it afresh"


def test_a_file_whose_reading_stopped_may_be_sent_again(conn, tmp_path, monkeypatch):
    tenant = _start_db(conn, monkeypatch)
    f = tmp_path / "stopped.pdf"
    f.write_bytes(b"%PDF-1.4 adr184 " + uuid.uuid4().bytes)
    run = inbox.start(tenant, f, "educator@school", pages=1)
    conn.execute("update flow_run set status = 'error' where id = %s", (run,))
    assert inbox.start(tenant, f, "educator@school", pages=1)
