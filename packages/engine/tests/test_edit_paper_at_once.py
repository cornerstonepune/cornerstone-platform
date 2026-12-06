"""Two people at once, two real connections, committed and forgotten: a change to the others waits for a copy another
educator is editing, then sees it replaced and changes nobody (ADR 0131 decision 5)."""

import threading

import pytest

from engine.core import db
from engine.w2_print import edit_others, edit_paper
from tests.test_edit_paper import BY, _ids, _row
from tests.test_edit_paper_others import _made

pytestmark = pytest.mark.usefixtures("forgets_what_it_commits")


@pytest.fixture
def two(request):
    with db.connect() as a, db.connect() as b:
        yield a, b
        a.rollback()
        b.rollback()


def test_an_edit_in_between_is_waited_for_and_then_the_whole_change_is_refused(two):
    a, b = two
    copies = _made(a, rolls=["71", "72", "73"])
    ids = _ids(a, copies["71"])
    first = edit_paper.remove(a, copies["71"], ids[4:], BY)
    a.commit()
    newer = edit_paper.remove(b, copies["72"], ids[:1], BY)["qr"]  # made, its lock held, not committed
    said = []

    def apply():
        try:
            edit_others.apply_to_others(a, first["qr"], [copies["73"], copies["72"]], BY)
        except Exception as e:
            said.append(str(e))

    t = threading.Thread(target=apply)
    t.start()
    t.join(2)
    assert t.is_alive(), "it waits for the copy being changed"
    b.commit()
    t.join(60)
    assert said == [f"roll 72: Changed since: use {newer}."]
    a.rollback()
    assert _row(a, copies["73"])["print_status"] == "new", "nobody else was changed"
