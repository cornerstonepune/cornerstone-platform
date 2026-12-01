"""Stopping a kind of question never ends the reading of a scan, and takes back no copy that left meanwhile (ADR 0135):
two real connections. No stop here is committed."""

import threading

import pytest

from engine.core import db
from engine.w1_bank import retire
from engine.w2_print import edit_paper, hold
from tests import test_paper_held as held
from tests.test_edit_paper import BY, _ids, _row

pytestmark = pytest.mark.usefixtures("forgets_what_it_commits")
two, scans = held.two, held.scans


def _kind(conn, qr):
    return conn.execute(
        "select skill_set_code as code, difficulty as level, question_type_of(fmt, template) as kind from item"
        " where id = %s",
        (_ids(conn, qr)[0],),
    ).fetchone()


def _stop(conn, k):
    return retire.stop(conn, k["code"], k["kind"], BY, k["level"])


def _state(conn, k, qrs):
    """Everything a stop writes: the kind, the level's approval, the history and the copies."""
    return (
        conn.execute("select count(*) as n from kind_stopped").fetchone(),
        conn.execute("select level_approved from skill where code = %s", (k["code"],)).fetchone(),
        conn.execute("select count(*) as n from change_log").fetchone(),
        [_row(conn, q) for q in qrs],
    )


def _waits(conn, k):
    """A stop asked on `conn` while another holds one of its copies: the thread, what it answered or what ended it."""
    conn.execute("set lock_timeout = '30s'")
    conn.commit()
    out = []

    def run():
        try:
            out.append(_stop(conn, k))
        except Exception as e:
            out.append(repr(e))

    t = threading.Thread(target=run)
    t.start()
    t.join(1)
    assert t.is_alive(), "it waits for the copy being changed"
    return t, out


@pytest.mark.parametrize("met,next_", [(2, 0), (0, 2)])
def test_a_stop_never_ends_a_reading_and_is_refused_in_words(two, scans, met, next_):
    a, b = two
    qrs = [qr for _, qr in held._class(a)[1]]
    k = _kind(a, qrs[0])
    was = _state(a, k, qrs)
    a.commit()
    for c in two:
        c.execute("set lock_timeout = '30s'")
        c.commit()
    scans(b, qrs[met])
    # the next is met after the stop's own deadlock check (1s): the reading would be the one ended
    t, said = held._after(b, scans, qrs[next_], 1.5)
    try:
        out = _stop(a, k)
        now = _state(a, k, qrs)
    finally:
        a.rollback()
        t.join(30)
    assert said == [], "the reading goes on"
    assert out["stopped"] is False and out["withdrawn"] == []
    assert out["why"] == f"{qrs[met]}: {hold.IN_USE}"
    assert now == was, "nothing written"
    kept = b.execute(
        "select count(*) as n from capture c join sheet_instance s on s.id = c.sheet_instance_id"
        " where s.qr_code = any(%s) and c.status = 'processed'",
        ([qrs[met], qrs[next_]],),
    ).fetchone()
    assert kept["n"] == 2, "both copies are kept whole"


@pytest.mark.parametrize("leaves", ["printed", "given", "read"])
def test_a_copy_that_left_while_the_stop_waited_keeps_its_approval(two, scans, leaves):
    a, b = two
    stays, qr = (q for _, q in held._class(a, 2)[1])
    k = _kind(a, qr)
    edit_paper._paper(a, qr, lock=True)
    t, out = _waits(b, k)
    {"printed": held._print, "given": held._give, "read": lambda c, q: scans(c, q)}[leaves](a, qr)
    a.commit()
    t.join(30)
    assert out[0]["stopped"] is True
    assert stays in out[0]["withdrawn"] and qr not in out[0]["withdrawn"]
    assert _row(b, stays)["approved_by"] is None
    assert _row(b, qr)["approved_by"] == BY and _row(b, qr)["print_status"] != "new"


def test_a_copy_whose_print_was_opened_is_not_sent_back_nor_counted(two):
    a, _ = two
    stays, qr = (q for _, q in held._class(a, 2)[1])
    k = _kind(a, qr)
    held._print(a, qr)
    a.commit()
    said = retire.touches(a, k["code"], k["kind"], k["level"])["withdraw"]
    out = _stop(a, k)
    assert said == out["withdrawn"]
    assert stays in said and qr not in said
    assert _row(a, qr)["approved_by"] == BY


def test_a_copy_approved_while_the_stop_waited_refuses_it(two):
    a, b = two
    first, late = (q for _, q in held._class(a, 2, approve=False)[1])
    edit_paper.approve(a, first, BY)
    a.commit()
    k = _kind(a, first)
    edit_paper._paper(a, first, lock=True)
    t, out = _waits(b, k)
    edit_paper.approve(a, late, BY)
    was = _state(a, k, [first, late])
    a.commit()
    t.join(30)
    assert out[0]["stopped"] is False and out[0]["withdrawn"] == []
    assert late in out[0]["why"] and first not in out[0]["why"]
    assert _state(b, k, [first, late]) == was, "nothing written"


def test_a_copy_whose_reading_ends_as_the_stop_takes_its_rows_is_not_sent_back(two, scans, monkeypatch):
    """The reader kept the copy when the stop listed it, and commits before the stop takes the copies' rows."""
    a, b = two
    stays, qr = (q for _, q in held._class(a, 2)[1])
    k = _kind(a, qr)
    a.execute("set lock_timeout = '3s'")
    a.commit()
    scans(b, qr)
    real = hold.in_use

    def ends_then(conn, qrs):
        b.commit()
        return real(conn, qrs)

    monkeypatch.setattr(hold, "in_use", ends_then)
    out = _stop(a, k)
    assert stays in out["withdrawn"] and qr not in out["withdrawn"]
    assert _row(a, qr)["approved_by"] == BY


def test_a_stop_at_every_level_takes_back_each_copy_once(two):
    a, _ = two
    qrs = [q for _, q in held._class(a, 2)[1]]
    k = _kind(a, qrs[0])
    out = retire.stop(a, k["code"], k["kind"], BY)
    assert out["stopped"] is True
    assert all(out["withdrawn"].count(q) == 1 for q in qrs)
    kept = db.one(
        a,
        "select sum((select count(*) from jsonb_array_elements_text(after -> 'withdrawn') w where w = %s)) as n"
        " from change_log where row_id like %s and op = 'stop_kind'",
        (qrs[0], f"{k['code']} %"),
    )
    assert kept["n"] == 1


def test_a_copy_approved_once_the_stop_has_looked_is_never_waited_for(two, scans, monkeypatch):
    """Approved and met by the reader after the stop's last look: not held, so its row is not touched."""
    a, b = two
    first, late = (q for _, q in held._class(a, 2, approve=False)[1])
    edit_paper.approve(a, first, BY)
    a.commit()
    k = _kind(a, first)
    real = retire._tenant

    def meanwhile(conn):
        edit_paper.approve(b, late, BY)
        b.commit()
        scans(b, late)
        return real(conn)

    monkeypatch.setattr(retire, "_tenant", meanwhile)
    a.execute("set lock_timeout = '3s'")
    a.commit()
    out = _stop(a, k)
    assert first in out["withdrawn"] and late not in out["withdrawn"]


def test_a_stop_that_waits_too_long_is_refused_in_words(two):
    """The children of its copies are held, as while papers are made for them: the page shows `why`, and no 409."""
    a, b = two  # `b` gives up after 1.5 s
    qrs = [q for _, q in held._class(a, 2)[1]]
    k = _kind(a, qrs[0])
    was = _state(a, k, qrs)
    a.commit()
    hold.to_change(a, qrs)
    out = _stop(b, k)
    assert out["stopped"] is False and "try again in a few minutes" in out["why"]
    assert _state(b, k, qrs) == was, "nothing written, and the request goes on"
