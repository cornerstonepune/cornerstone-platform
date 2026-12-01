"""A copy is printed, given, changed or approved by one person at a time (ADR 0131): two real connections, committed and
forgotten. Found by the review of 1 Dec 2026, each reproduced before its fix."""

import threading
import uuid

import psycopg
import pytest

from engine.core import db, settings
from engine.w1_bank import retire
from engine.w2_print import edit_others, edit_paper, focus_paper, given, hold, maker, pack
from engine.w3_read import legacy
from tests.rows import a_child_in
from tests.test_edit_paper import ASK, BY, WEEK, _ids, _row
from tests.test_edit_paper_many import _edits

pytestmark = pytest.mark.usefixtures("forgets_what_it_commits")


@pytest.fixture
def two():
    with db.connect() as a, db.connect() as b:
        b.execute("set lock_timeout = '1500ms'")
        b.commit()
        yield a, b
        a.rollback()
        b.rollback()


def _class(conn, n=3, kind="practice", approve=True, reverse=False):
    """A class of the test's own with one paper for all, committed: [(child, code)] in roll order. `reverse`: the children
    stand in the roll the other way round from their ids, so a change made in roll order meets them backwards."""
    tenant = conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
    section = f"HELD-{uuid.uuid4().hex[:6].upper()}"
    kids = [str(a_child_in(conn, section, "G3", str(90 + i), tenant)) for i in range(n)]
    for i, k in enumerate(sorted(kids, reverse=reverse)):
        conn.execute("update enrolment set roll_no = %s where child_id = %s", (str(i + 1), k))
    made = maker.make(conn, section, kids, WEEK, kind, "same", BY, ASK, approve=approve)
    conn.commit()
    return section, list(zip(sorted(kids, reverse=reverse), made["qrs"], strict=True))


def _said(conn, flow, qr):
    return conn.execute(
        "select count(*) as n from flow_run where flow = %s and request -> 'qrs' ? %s", (flow, qr)
    ).fetchone()["n"]


def _print(conn, qr):
    edit_paper.print_opened(conn, [qr], BY)


def _give(conn, qr):
    tenant = conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
    given.given(conn, tenant, [qr], settings.school_today(conn), BY)


LEAVES = pytest.mark.parametrize("leave,flow", [(_print, "printed"), (_give, "given")])


@LEAVES
def test_a_copy_cannot_be_printed_or_given_while_it_is_being_changed_and_then_says_the_newer_code(
    two, leave, flow
):
    a, b = two
    _, [(_, qr)] = _class(a, 1)
    new = edit_paper.remove(a, qr, _ids(a, qr)[4:], BY)["qr"]  # made, not committed
    with pytest.raises(psycopg.errors.LockNotAvailable):
        leave(b, qr)
    b.rollback()
    a.commit()
    with pytest.raises(ValueError, match=f"{qr} was changed since: use {new}"):
        leave(b, qr)
    b.rollback()
    assert _said(b, flow, qr) == 0


@LEAVES
def test_a_copy_being_printed_or_given_is_not_changed(two, leave, flow):
    b, a = two  # `a` is the one that waits
    _, [(_, qr)] = _class(b, 1)
    leave(b, qr)
    with pytest.raises(psycopg.errors.LockNotAvailable):
        edit_paper.remove(a, qr, _ids(a, qr)[4:], BY)
    a.rollback()
    b.commit()
    with pytest.raises(PermissionError, match="already printed"):
        edit_paper.remove(a, qr, _ids(a, qr)[4:], BY)


@LEAVES
def test_no_copy_is_printed_or_given_between_the_check_and_the_change_of_the_others(
    two, leave, flow, monkeypatch
):
    a, b = two
    _, kids = _class(a)
    qrs = [qr for _, qr in kids]
    first = edit_paper.remove(a, qrs[0], _ids(a, qrs[0])[4:], BY)
    a.commit()
    real, tried = focus_paper.print_paper, []

    def meanwhile(*args, **kw):
        if not tried:  # the first copy is being made: someone prints the second, not made yet
            try:
                leave(b, qrs[2])
                b.commit()
                tried.append("left")
            except psycopg.errors.LockNotAvailable:
                b.rollback()
                tried.append("waited")
        return real(*args, **kw)

    monkeypatch.setattr(edit_paper.focus_paper, "print_paper", meanwhile)
    edit_others.apply_to_others(a, first["qr"], qrs[1:], BY)
    a.commit()
    assert tried == ["waited"]
    assert _said(b, flow, qrs[2]) == 0, "no copy is void and printed at once"


def test_an_approval_waits_for_a_change_and_approves_no_copy_that_was_replaced(two):
    a, b = two
    section, kids = _class(a, 2, approve=False)
    qr = kids[0][1]
    edit_paper.remove(a, qr, _ids(a, qr)[4:], BY)
    with pytest.raises(psycopg.errors.LockNotAvailable):
        pack.approve(b, section, WEEK, "practice", BY)
    b.rollback()
    with pytest.raises(psycopg.errors.LockNotAvailable):
        edit_paper.approve(b, qr, BY)
    b.rollback()
    a.commit()
    with pytest.raises(PermissionError):
        edit_paper.approve(b, qr, BY)


def _at_once(conn, monkeypatch, first_step, other):
    """Run `first_step` on `conn`; when its first copy has been made, start `other` on a thread and go on. What each
    raised, if anything."""
    said: dict = {}
    real = focus_paper.print_paper
    thread = None

    def run():
        try:
            other()
        except Exception as e:
            said["other"] = e

    def meanwhile(*args, **kw):
        nonlocal thread
        out = real(*args, **kw)
        if thread is None:
            thread = threading.Thread(target=run)
            thread.start()
            thread.join(1.5)  # it is waiting for what this one holds
        return out

    monkeypatch.setattr(edit_paper.focus_paper, "print_paper", meanwhile)
    try:
        first_step()
        conn.commit()
    except Exception as e:
        said["first"] = e
        conn.rollback()
    monkeypatch.undo()
    thread.join(60)
    return said


def test_making_papers_for_the_same_children_waits_and_never_deadlocks(two, monkeypatch):
    a, b = two
    b.execute("set lock_timeout = '30s'")
    section, kids = _class(a, 4, reverse=True)
    qrs = [qr for _, qr in kids]
    first = edit_paper.remove(a, qrs[0], _ids(a, qrs[0])[4:], BY)
    a.commit()

    def make():
        maker.make(b, section, [c for c, _ in kids], WEEK, "assessment", "same", BY, ASK)
        b.commit()

    said = _at_once(a, monkeypatch, lambda: edit_others.apply_to_others(a, first["qr"], qrs[1:], BY), make)
    assert said == {}


def test_a_pack_approved_while_the_others_are_changed_waits_and_never_deadlocks(two, monkeypatch):
    a, b = two
    b.execute("set lock_timeout = '30s'")
    section, kids = _class(a, 4, approve=False, reverse=True)
    qrs = [qr for _, qr in kids]
    first = edit_paper.remove(a, qrs[0], _ids(a, qrs[0])[4:], BY)
    a.commit()

    def approve():
        pack.approve(b, section, WEEK, "practice", BY)
        b.commit()

    said = _at_once(a, monkeypatch, lambda: edit_others.apply_to_others(a, first["qr"], qrs[1:], BY), approve)
    assert said == {}
    new = a.execute(
        "select print_status, approved_by from sheet_instance where section = %s and print_status <> 'void'"
        " and replaced_by is null and id in (select replaced_by from sheet_instance where section = %s)",
        (section, section),
    ).fetchall()
    assert len(new) == 4
    changed = [r for r in new if r["approved_by"]]
    assert len(changed) <= 1, "a copy no one saw when they approved is not approved"


@pytest.fixture
def scans(monkeypatch, tmp_path):
    """The real reader (`legacy.import_scan`), in the one transaction that reads a file: only the picture and the model are
    stood in for. It keeps every copy it has met until the file ends."""
    monkeypatch.setattr(legacy, "render_pages", lambda p, pages=None: [b"jpeg"])
    monkeypatch.setattr(legacy, "mask_name_band", lambda j, f: j)
    monkeypatch.setattr(legacy.ocr, "client", lambda: None)
    monkeypatch.setattr(legacy.reading, "read_pages", lambda *a: [])

    def read(conn, qr):
        f = tmp_path / f"{qr}.pdf"
        f.write_bytes(qr.encode())
        row = conn.execute(
            "select t.id, t.tenant_id, si.child_id from sheet_instance si join sheet_template t"
            " on t.id = si.sheet_template_id where si.qr_code = %s",
            (qr,),
        ).fetchone()
        paper = {
            "id": row["id"],
            "tenant_id": row["tenant_id"],
            "qr": qr,
            "key": {"pages": []},
            "paper_pages": [],
        }
        with conn.transaction():
            legacy.import_scan(conn, f, qr, str(row["child_id"]), BY, rows=(paper, {}))

    return read


def _after(conn, scans, qr, seconds=0.5):
    """The scan of this copy met while someone else has asked: [] if the reading goes on, or what ended it."""
    said = []

    def run():
        try:
            scans(conn, qr)
            conn.commit()
        except Exception as e:
            conn.rollback()
            said.append(repr(e))

    t = threading.Timer(seconds, run)
    t.start()
    return t, said


@LEAVES
def test_a_copy_is_printed_and_given_while_its_scan_is_being_read(two, scans, leave, flow):
    a, b = two
    _, kids = _class(a, 2)
    b.execute("set lock_timeout = '1500ms'")
    for _, qr in kids:
        scans(b, qr)
    a.execute("set lock_timeout = '1500ms'")
    a.commit()
    for _, qr in kids:
        leave(a, qr)
    a.commit()
    b.commit()
    assert _said(a, flow, kids[0][1]) == 1


@pytest.mark.parametrize("met,next_", [(2, 1), (1, 2)])
def test_a_change_of_several_never_ends_a_reading_and_names_the_child(two, scans, met, next_):
    """Found by the third review: the reader holds one copy and meets another, whichever way round they are locked."""
    a, b = two
    _, kids = _class(a)
    qrs = [qr for _, qr in kids]
    first = edit_paper.remove(a, qrs[0], _ids(a, qrs[0])[4:], BY)["qr"]
    a.commit()
    b.execute("set lock_timeout = '30s'")
    b.commit()
    scans(b, qrs[met])
    t, said = _after(b, scans, qrs[next_], 0.1)
    with pytest.raises(ValueError, match=f"roll {met + 1}: Its scan is being read"):
        edit_others.apply_to_others(a, first, qrs[1:], BY)
    a.rollback()
    with pytest.raises(PermissionError, match="being read|already|answers"):
        edit_paper.remove(a, qrs[met], _ids(a, qrs[met])[4:], BY)
    a.rollback()
    t.join(30)
    assert said == []


def test_a_pack_is_refused_at_once_while_a_scan_is_being_read(two, scans):
    a, b = two
    section, kids = _class(a, 3, approve=False)
    qrs = [qr for _, qr in kids]
    b.execute("set lock_timeout = '30s'")
    b.commit()
    scans(b, qrs[2])
    t, said = _after(b, scans, qrs[0], 0.1)
    with pytest.raises(psycopg.errors.LockNotAvailable):
        pack.approve(a, section, WEEK, "practice", BY)
    a.rollback()
    t.join(30)
    assert said == []


def test_whoever_waits_gives_up_after_fifteen_seconds(two):
    a, _ = two
    _, [(_, qr)] = _class(a, 1)
    for took in (hold.to_change, hold.to_leave):
        took(a, [qr])
        assert a.execute("show lock_timeout").fetchone()["lock_timeout"] == "15s"
        a.commit()
        assert a.execute("show lock_timeout").fetchone()["lock_timeout"] == "0"
        a.commit()


def test_a_stopped_kind_never_brings_back_a_copy_replaced_while_it_waited(two):
    a, b = two
    _, [(_, qr)] = _class(a, 1)
    k = a.execute(
        "select skill_set_code as code, difficulty as level, question_type_of(fmt, template) as kind from item"
        " where id = %s",
        (_ids(a, qr)[0],),
    ).fetchone()
    b.execute("set lock_timeout = '30s'")
    b.commit()
    edit_paper.remove(a, qr, _ids(a, qr)[4:], BY)
    out = []
    t = threading.Thread(target=lambda: out.append(retire.stop(b, k["code"], k["kind"], BY, k["level"])))
    t.start()
    t.join(1)
    assert t.is_alive(), "it waits for the copy being changed"
    a.commit()
    t.join(30)
    assert _row(b, qr)["print_status"] == "void"
    assert out and qr not in out[0]["withdrawn"]


def test_a_pack_approved_while_copies_are_changed_locks_them_in_the_one_order(two):
    """The change has the children and waits for its first copy; the pack must not hold the others meanwhile."""
    a, b = two
    for c in (a, b):
        c.execute("set lock_timeout = '30s'")
        c.commit()
    while True:  # the first in id order is not the first as they lie, which is how the pack would meet them
        section, kids = _class(a, 6, approve=False)
        qrs = [qr for _, qr in kids]
        at = "select qr_code as qr from sheet_instance where qr_code = any(%s) order by {} limit 1"
        first, lies = (a.execute(at.format(by), (qrs[1:],)).fetchone()["qr"] for by in ("id", "ctid"))
        if first != lies:
            break
    new = edit_paper.remove(a, qrs[0], _ids(a, qrs[0])[4:], BY)["qr"]
    a.commit()
    said = []

    def run(conn, what):
        try:
            what()
            conn.commit()
        except Exception as e:
            conn.rollback()
            said.append(repr(e))

    with db.connect() as c:
        hold.to_leave(c, [first])
        change = threading.Thread(
            target=run, args=(a, lambda: edit_others.apply_to_others(a, new, qrs[1:], BY))
        )
        change.start()
        change.join(1)
        approve = threading.Thread(
            target=run, args=(b, lambda: pack.approve(b, section, WEEK, "practice", BY))
        )
        approve.start()
        approve.join(1)
        c.rollback()
    change.join(60)
    approve.join(60)
    assert said == []


def test_a_change_asked_twice_is_made_once_and_the_second_says_so(two):
    """A slow answer, the copies read again before it was kept, and Apply pressed again (ADR 0131 decision 8)."""
    a, b = two
    b.execute("set lock_timeout = '30s'")
    _, kids = _class(a)
    qrs = [qr for _, qr in kids]
    first = edit_paper.remove(a, qrs[0], _ids(a, qrs[0])[4:], BY)
    a.commit()
    one = edit_others.apply_to_others(a, first["qr"], qrs[1:], BY)  # kept only after the second has asked
    out = []
    t = threading.Thread(target=lambda: out.append(edit_others.apply_to_others(b, first["qr"], qrs[1:], BY)))
    t.start()
    t.join(1)
    edits = len(_edits(a))
    a.commit()
    t.join(30)
    b.commit()
    assert [(m["was"], m["qr"]) for m in out[0]["made"]] == [(m["was"], m["qr"]) for m in one["made"]]
    assert len(_edits(b)) == edits, "nothing made twice"
    assert all(_row(b, m["qr"])["print_status"] == "new" for m in one["made"])
