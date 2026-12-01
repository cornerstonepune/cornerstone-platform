"""What the review of 1 Dec 2026 found in changing papers before print (ADR 0131), one transaction each, rolled back.
The races between two people are in test_paper_held.py."""

import pytest
from fastapi.testclient import TestClient
from psycopg import errors
from typer.testing import CliRunner

from engine.api import deps
from engine.api.app import app
from engine.core import db, weeks
from engine.w1_bank import retire
from engine.w2_print import cli_week, edit_others, edit_paper, maker, pack
from tests import test_edit_paper
from tests.rows import a_class
from tests.test_edit_paper import BY, SECTION, WEEK, _another, _ids, _row
from tests.test_edit_paper_many import _edits
from tests.test_edit_paper_others import _by_roll, _made
from tests.test_maker import _child

conn = test_edit_paper.conn  # the real schema, rolled back


@pytest.fixture
def client(conn, monkeypatch):
    monkeypatch.setenv("ENGINE_KEY", "a test's own")
    app.dependency_overrides[deps.get_conn] = lambda: conn
    yield TestClient(app, headers={"X-Engine-Key": "a test's own"}, raise_server_exceptions=False)
    app.dependency_overrides.clear()


def _child_of(conn, qr):
    return conn.execute("select child_id from sheet_instance where qr_code = %s", (qr,)).fetchone()[
        "child_id"
    ]


# ---- the pack printed -------------------------------------------------------------------------------------------------


def test_the_packs_pdf_over_http_counts_as_printed(conn, client):
    made = _made(conn, rolls=["1", "2"], approve=True)
    assert client.get(f"/week/{SECTION}/{WEEK}/practice/pack.pdf").status_code == 200
    with pytest.raises(PermissionError, match="already printed"):
        edit_paper.remove(conn, made["1"], _ids(conn, made["1"])[4:], BY)


def test_the_packs_pdf_from_the_command_counts_as_printed(conn, monkeypatch):
    made = _made(conn, rolls=["1", "2"], approve=True)

    class Held:
        def __enter__(self):
            return conn

        def __exit__(self, *a):
            return False

    monkeypatch.setattr(cli_week.db, "connect", lambda *a: Held())
    out = CliRunner().invoke(cli_week.week_app, ["pack", SECTION, WEEK])
    assert out.exit_code == 0, out.output
    assert edit_paper.review(conn, made["2"])["state"] == "printed"


def test_a_refused_pack_records_nothing(conn, tmp_path):
    made = _made(conn, rolls=["1", "2"])
    with pytest.raises(PermissionError):
        pack.pdf(conn, SECTION, WEEK, "practice", tmp_path)
    assert edit_paper.review(conn, made["1"])["state"] == "waiting"


def test_a_copy_not_approved_is_not_recorded_as_printed(conn):
    made = _made(conn, rolls=["1"])
    with pytest.raises(ValueError, match="not approved for print"):
        edit_paper.print_opened(conn, [made["1"]], BY)


# ---- a child who moved or left ----------------------------------------------------------------------------------------


def _moved(conn, child):
    conn.execute(
        "update enrolment set class_id = %s, roll_no = '77' where child_id = %s",
        (a_class(conn, "EDITMOVED", "G3", db_tenant(conn)), child),
    )


def _left(conn, child):
    conn.execute("update child set active = false where id = %s", (child,))


def db_tenant(conn):
    return conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]


@pytest.mark.parametrize("gone,why", [(_moved, "not in EDITTEST now"), (_left, "has left")])
def test_a_child_who_moved_or_left_keeps_their_copy_and_says_why(conn, gone, why):
    five = _made(conn)
    ids = _ids(conn, five["1"])
    child = _child_of(conn, five["3"])
    first = edit_paper.remove(conn, five["1"], ids[4:], BY)
    gone(conn, child)
    (c,) = [x for x in edit_others.others(conn, first["qr"])["copies"] if x["child_id"] == str(child)]
    assert not c["can"] and why in c["why"]
    edits = len(_edits(conn))
    with pytest.raises(ValueError, match=why):
        edit_others.apply_to_others(conn, first["qr"], [five["2"], five["3"]], BY)
    for edit in (
        lambda: edit_paper.remove(conn, five["3"], ids[4:], BY),
        lambda: edit_paper.add(conn, five["3"], _another(conn, five["3"])["id"], BY),
    ):
        with pytest.raises(PermissionError, match=why):
            edit()
    assert why in edit_paper.review(conn, five["3"])["why_not"]
    assert len(_edits(conn)) == edits and _row(conn, five["2"])["print_status"] == "new"


def test_the_new_copy_is_of_the_class_of_the_copy_it_replaces(conn, monkeypatch):
    """Even when the child moves between the check and the making: the copy is the class practice's, not the child's."""
    five = _made(conn, rolls=["1"])
    child, real = _child_of(conn, five["1"]), edit_paper.focus_paper.print_paper

    def meanwhile(*a, **k):
        _moved(conn, child)
        return real(*a, **k)

    monkeypatch.setattr(edit_paper.focus_paper, "print_paper", meanwhile)
    out = edit_paper.remove(conn, five["1"], _ids(conn, five["1"])[4:], BY)
    row = conn.execute("select section from sheet_instance where qr_code = %s", (out["qr"],)).fetchone()
    assert row["section"] == SECTION


# ---- what counts as given ---------------------------------------------------------------------------------------------


def _given(conn, child):
    return {
        str(r["item_id"])
        for r in conn.execute("select item_id from item_exposure where child_id = %s", (child,))
    }


def test_only_the_questions_on_the_copy_that_stands_count_as_given(conn):
    made = _made(conn, rolls=["1", "2"])
    pack.approve(conn, SECTION, WEEK, "practice", BY)
    ids, child = _ids(conn, made["1"]), _child_of(conn, made["1"])
    assert _given(conn, child) == set(ids)
    out = edit_paper.remove(conn, made["1"], ids[4:], BY)
    assert _given(conn, child) == set(), "it waits: given to no one"
    pack.approve(conn, SECTION, WEEK, "practice", BY)
    assert _given(conn, child) == set(ids[:4])
    again = edit_paper.remove(conn, out["qr"], ids[3:4], BY)
    edit_paper.approve(conn, again["qr"], BY)
    assert _given(conn, child) == set(ids[:3])
    assert _given(conn, _child_of(conn, made["2"])) == set(ids), "another child's are their own"


def test_a_question_given_before_or_on_another_approved_copy_still_counts(conn):
    made = _made(conn, rolls=["1"])
    ids, child = _ids(conn, made["1"]), _child_of(conn, made["1"])
    conn.execute(
        "insert into item_exposure (tenant_id, child_id, item_id, week, created_at)"
        " select tenant_id, id, %s, '2020-01-06', now() - interval '9 days' from child where id = %s",
        (ids[5], child),
    )
    edit_paper.approve(conn, made["1"], BY)
    # the same questions on another approved copy of the same child, in the same transaction's moment
    other = maker.focus_paper.print_paper(
        conn, str(child), WEEK, BY, "assessment", {"areas": edit_paper.covers(edit_paper.questions(conn, ids[:1]))},
        "chosen", ids=ids[:1],
    )  # fmt: skip
    edit_paper.remove(conn, made["1"], ids[4:], BY)
    assert _given(conn, child) == {ids[0], ids[5]}, other


def test_questions_of_an_approval_a_stopped_kind_took_back_do_not_count_either(conn):
    made = _made(conn, rolls=["1"])
    edit_paper.approve(conn, made["1"], BY)
    child = _child_of(conn, made["1"])
    k = conn.execute(
        "select skill_set_code as code, difficulty as level, question_type_of(fmt, template) as kind from item"
        " where id = %s",
        (_ids(conn, made["1"])[0],),
    ).fetchone()
    out = retire.stop(conn, k["code"], k["kind"], BY, k["level"])
    assert made["1"] in out["withdrawn"]
    assert _given(conn, child) == set()


# ---- one class's pack -------------------------------------------------------------------------------------------------


def _generated(conn, child, section):
    """A paper generated before step 7: found through its template's week; the copy may name its class."""
    t = db_tenant(conn)
    ids = [
        r["id"] for r in conn.execute("select id from item where status = 'active' order by item_key limit 2")
    ]
    template = conn.execute(
        "insert into sheet_template (tenant_id, band, week, item_ids, source) values (%s, 'G3', %s, %s, 'generated')"
        " returning id",
        (t, weeks.day(WEEK), ids),
    ).fetchone()["id"]
    qr = f"CSGEN{str(template)[:6]}"
    conn.execute(
        "insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, section, print_status)"
        " values (%s, %s, %s, %s, %s, 'new')",
        (t, qr, template, child, section),
    )
    return qr


@pytest.mark.parametrize("named", [True, False])
def test_approving_one_classs_pack_never_touches_another_classs(conn, named):
    mine, theirs = _child(conn, "1", "PACKONE"), _child(conn, "1", "PACKTWO")
    a = _generated(conn, mine, "PACKONE" if named else None)
    b = _generated(conn, theirs, "PACKTWO" if named else None)
    spare = _generated(conn, None, "PACKTWO")
    out = pack.approve(conn, "PACKONE", WEEK, "practice", BY)
    assert out["qr_codes"] == [a]
    assert _row(conn, b)["print_status"] == _row(conn, spare)["print_status"] == "new"
    assert _given(conn, mine) and not _given(conn, theirs)


# ---- refusals in words ------------------------------------------------------------------------------------------------


def test_a_deadlock_is_said_in_words_and_never_as_500(client, monkeypatch):
    def locked(*a, **k):
        raise errors.DeadlockDetected("deadlock detected")

    monkeypatch.setattr(edit_paper, "remove", locked)
    res = client.post(
        "/paper/CS000000/remove", json={"by": BY, "item_ids": ["00000000-0000-4000-8000-000000000000"]}
    )
    assert res.status_code == 409 and "at the same moment" in res.json()["detail"]


def test_a_copy_that_cannot_be_made_part_way_names_the_child(conn, monkeypatch):
    five = _made(conn)
    first = edit_paper.remove(conn, five["1"], _ids(conn, five["1"])[4:], BY)
    real = edit_paper._refuse_if_fixed

    def printed_meanwhile(c, p):
        if p["qr"] == five["4"]:
            raise PermissionError("This paper is already printed. Make a new one to change it.")
        return real(c, p)

    monkeypatch.setattr(edit_paper, "_refuse_if_fixed", printed_meanwhile)
    with pytest.raises(ValueError, match="^roll 4: This paper is already printed"), conn.transaction():
        edit_others.apply_to_others(conn, first["qr"], [five["2"], five["4"]], BY)
    assert _by_roll(conn, first["qr"])["2"]["qr"] == five["2"]
