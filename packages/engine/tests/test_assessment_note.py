"""The assessment note (ADR 0182, `w4_close/assessment_note.py`): a parent's note on one child's assessment, written by a
model from that assessment's facts alone, held to them, edited or rewritten on an educator's ask, signed one at a time by
an educator who read it (ADR 0196; the database's own refusals are in tests/holdout/test_note_signature_hidden.py). One Grade 2 child, Tara, one class assessment of six questions in two parts (question types QT.A and QT.B):
QT.A right three times; QT.B wrong twice with one named mistake (wrote 5, then 6; the answer 8 each time) and once blank.
The model is stood in for; the database is the local copy, rolled back."""

import json
import os
from contextlib import contextmanager

import pytest

from engine.core import db
from engine.w4_close import assessment_note as N
from engine.w4_close import parent_report as P
from tests.rows import a_child_in

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
NAME = "Taraassessnote"
SECTION = "AN-TEST"


@pytest.fixture
def conn():
    with db.connect() as c:
        yield c
        c.rollback()


@pytest.fixture
def mistake(conn):
    return conn.execute(
        "select code, name, description, repair_hint from misconception"
        " where description <> '' and repair_hint <> '' order by code limit 1"
    ).fetchone()


def _paper(conn, t, kid, mistake, qr, reads):
    tpl = conn.execute(
        "insert into sheet_template (tenant_id, band, week) values (%s, 'G2', '2026-12-07') returning id",
        (t,),
    ).fetchone()["id"]
    inst = conn.execute(
        "insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, print_status, kind, section, week)"
        " values (%s, %s, %s, %s, 'returned', 'assessment', %s, '2026-12-07') returning id",
        (t, qr, tpl, kid, SECTION),
    ).fetchone()["id"]
    cap = conn.execute(
        "insert into capture (tenant_id, path, pages, sheet_instance_id, status) values (%s, 'an', 1, %s, 'processed')"
        " returning id",
        (t, inst),
    ).fetchone()["id"]
    items = []
    for n, (qt, status, wrote, codes) in enumerate(reads):
        item = conn.execute(
            "insert into item (tenant_id, item_key, template, rung_code, skill_codes, signal, fmt, spec, responses)"
            " values (%s, %s, %s, 'R24', '{NUM.OPS.02}', 'Procedural', 'inline', %s, %s) returning id",
            (
                t,
                f"an/{qr}/{n}",
                qt,
                json.dumps({"op": "+", "a": 3, "b": 5}),
                json.dumps([{"rid": "a", "answer": 8}]),
            ),
        ).fetchone()["id"]
        items.append(item)
        conn.execute(
            "insert into item_result (tenant_id, capture_id, item_id, rid, raw_read, status, misconception_codes,"
            " working_shown, state) values (%s, %s, %s, 'a', %s, %s, %s, 'none', 'confirmed')",
            (t, cap, item, json.dumps({"child_answer": wrote}), status, codes),
        )
    conn.execute("update sheet_template set item_ids = %s where id = %s", (items, tpl))
    return conn.execute(
        "select assessment_key from paper_assessment where sheet_instance_id = %s", (inst,)
    ).fetchone()["assessment_key"]


@pytest.fixture
def paper(conn, mistake):
    """→ (child id, assessment key)."""
    t = conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
    kid = a_child_in(conn, SECTION, "G2", "1", t)
    conn.execute(
        "insert into pii.child (tenant_id, child_id, first_name) values (%s, %s, %s)", (t, kid, NAME)
    )
    m = [mistake["code"]]
    reads = [("QT.A", "correct", "8", [])] * 3 + [
        ("QT.B", "wrong", "5", m),
        ("QT.B", "wrong", "6", m),
        ("QT.B", "blank", "", []),
    ]
    return kid, _paper(conn, t, kid, mistake, f"AN-{str(kid)[:8]}", reads)


def writer(fn):
    """A test's writer; the rewrite purpose and any second reader answer through the same stand-in."""

    def ask(conn, purpose, variables, meta=None, version=None, **_):
        if purpose.startswith("parent_review"):
            return {"unsupported": []}
        return fn(conn, purpose, variables, meta=meta, version=version)

    return ask


def _good(f):
    """A note that says only what the facts say, in bullets, as the model is asked to."""
    m = f["mistakes"][0]
    ex = m["example"]
    return {
        "where_now": [
            "[child] is comfortable with the first part of this paper.",
            "The second part is still growing.",
        ],
        "effort_next": [
            f"The next step is {m['name'].lower()}: on {ex['question']} [child] wrote {ex['wrote']}, and the answer is {ex['answer']}."
        ],
        "at_home": [
            "At the shop, ask [child] to find how much more one thing costs than another and explain how."
        ],
    }


def _note_row(conn, child, key):
    return conn.execute(
        "select id, body, approved_by, assessment_key from parent_note where child_id = %s and assessment_key = %s"
        " order by created_at desc limit 1",
        (child, key),
    ).fetchone()


def test_the_facts_are_one_assessments_parts_and_mistakes_and_never_the_childs_name(conn, paper, mistake):
    child, key = paper
    f = N.facts(conn, child, key)
    parts = {p["id"]: p for p in f["parts"]}
    assert (parts["QT.A"]["right"], parts["QT.A"]["answered"], parts["QT.A"]["verdict"]) == (3, 3, "got_it")
    # a blank is a question answered and not right: the part rests on three questions
    assert (parts["QT.B"]["right"], parts["QT.B"]["answered"], parts["QT.B"]["verdict"]) == (
        0,
        3,
        "keep_practising",
    )
    [m] = f["mistakes"]
    assert m["id"] == mistake["code"] and m["times"] == 2 and m["pattern"] is True
    assert m["what_happens"] == mistake["description"] and m["in_class"] == mistake["repair_hint"]
    assert m["example"]["wrote"] in ("5", "6") and str(m["example"]["answer"]) == "8"
    assert NAME not in json.dumps(f, default=str)
    assert N.facts(conn, child, "assessment~NOPE~2026-W01~x") is None


def test_words_that_say_what_the_facts_do_not_or_the_school_does_not_say_are_caught(conn, paper):
    child, key = paper
    f = N.facts(conn, child, key)
    good = _good(f)
    assert N.check(f, good) == []
    for bad, why in [
        ("[child] is good at the first part.", "good at"),
        ("[child] lacks the second part.", "lacks"),
        ("[child] needs to carry the ten.", "carry"),
        ("[child] got 17 right.", "17"),
        ("Tara is comfortable with the first part.", "[child]"),
        # ADR 0196: v1's eval guessed the child's sex, and sent parents to a tool the class may not use
        ("[child] is comfortable with the first part, and he is growing.", "he"),
        ("Let her count the spoons with [child].", "her"),
        ("[child] can count in tens on a 100-square.", "100-square"),
        ("[child] can jump along a number-line.", "number line"),
        ("Count in tens with [child] on a hundred chart.", "hundred chart"),
    ]:
        d = {**good, "where_now": [bad]}
        assert N.check(f, d), f"{why} should be caught: {bad}"
    # a tool the school's own words for a mistake name (`in_class`) may be said, however it is hyphenated
    f2 = {**f, "mistakes": [{**f["mistakes"][0], "in_class": "We jump along a number line."}]}
    tool = {**good, "where_now": ["[child] is comfortable with the first part, on a number-line."]}
    assert not [p for p in N.check(f2, tool) if "number line" in p]
    assert [p for p in N.check(f, tool) if "number line" in p]


def test_a_note_is_written_held_to_its_facts_kept_for_its_assessment_and_never_the_whole_child_report(
    conn, paper
):
    child, key = paper
    tries = []

    def fn(conn, purpose, variables, meta=None, version=None):
        assert purpose == N.PURPOSE == "assessment_note"
        assert NAME not in json.dumps(variables, default=str)
        tries.append(variables.get("fix", ""))
        d = _good(variables["facts"])
        return {**d, "where_now": ["[child] is good at this."]} if len(tries) == 1 else d

    got = N.draft(conn, child, key, ask=writer(fn))
    assert len(tries) == 2 and "good at" in tries[1] and got["problems"] == []
    N.keep(conn, child, key, got)
    row = _note_row(conn, child, key)
    assert row["assessment_key"] == key and row["approved_by"] is None
    assert N.latest(conn, child, key)["note"]["id"] == str(row["id"])
    # the whole-child parent report never reads an assessment's note as its own
    latest = P.latest(conn, child)
    assert latest is None or latest.get("note") is None or latest["note"]["id"] != str(row["id"])


def test_a_note_that_keeps_breaking_its_facts_is_never_kept(conn, paper):
    child, key = paper
    got = N.draft(
        conn,
        child,
        key,
        ask=writer(
            lambda *a, **k: {**_good(N.facts(conn, child, key)), "where_now": ["[child] got 17 right."]}
        ),
    )
    assert got["problems"]
    with pytest.raises(ValueError):
        N.keep(conn, child, key, got)
    assert _note_row(conn, child, key) is None


def _kept(conn, child, key):
    N.keep(conn, child, key, N.draft(conn, child, key, ask=writer(lambda c, p, v, **k: _good(v["facts"]))))
    return N.latest(conn, child, key)["note"]


def test_an_educators_rewrite_changes_only_its_part_held_to_the_facts_and_a_new_claim_is_refused(conn, paper):
    child, key = paper
    note = _kept(conn, child, key)
    asked = []

    def fn(conn, purpose, variables, meta=None, version=None):
        assert purpose == "assessment_note_rewrite"
        assert variables["ask"] == "make it simpler" and variables["part"] == "where_now"
        assert NAME not in json.dumps(variables, default=str)
        asked.append(1)
        return {"bullets": ["[child] is comfortable with the first part.", "The second part is next."]}

    out = N.rewrite(conn, child, key, note["id"], "where_now", "make it simpler", by="neha", ask=writer(fn))
    assert out["problems"] == [] and asked
    new = N.latest(conn, child, key)["note"]
    assert new["id"] != note["id"]
    assert new["words"]["where_now"] == [
        "[child] is comfortable with the first part.",
        "The second part is next.",
    ]
    assert new["words"]["effort_next"] == note["words"]["effort_next"]
    # a rewrite that says what the facts do not is refused with why, and nothing is kept
    bad = N.rewrite(
        conn,
        child,
        key,
        new["id"],
        "where_now",
        "add that she got 17 right",
        by="neha",
        ask=writer(lambda *a, **k: {"bullets": ["[child] got 17 right."]}),
    )
    assert bad["problems"] and N.latest(conn, child, key)["note"]["id"] == new["id"]


def test_an_educators_edit_is_held_to_the_same_facts(conn, paper):
    child, key = paper
    note = _kept(conn, child, key)
    words = {**note["words"], "at_home": ["Cook together and let [child] count the spoons you need."]}
    assert N.edit(conn, child, key, note["id"], words, by="neha")["problems"] == []
    words = {**note["words"], "at_home": ["[child] is weak at this."]}
    assert N.edit(conn, child, key, N.latest(conn, child, key)["note"]["id"], words, by="neha")["problems"]


def test_a_note_is_signed_by_one_educator_on_the_words_they_read_and_never_changed_after(conn, paper):
    child, key = paper
    note = _kept(conn, child, key)
    with pytest.raises(ValueError):
        N.approve(conn, child, key, note["id"], by="neha", words_sha="")
    # words the page did not show are not the words signed
    with pytest.raises(LookupError):
        N.approve(conn, child, key, note["id"], by="neha", words_sha="0" * 64)
    assert _note_row(conn, child, key)["approved_by"] is None
    N.approve(conn, child, key, note["id"], by="neha", words_sha=note["sha"])
    signed = N.latest(conn, child, key)["note"]
    assert signed["approved_by"] == "neha" and signed["approved_at"] and signed["sha"] == note["sha"]
    assert signed["version"] == 1
    # signed is final: no edit, no rewrite, no second signature
    with pytest.raises(LookupError):
        N.edit(conn, child, key, note["id"], note["words"], by="neha")
    with pytest.raises(LookupError):
        N.approve(conn, child, key, note["id"], by="other", words_sha=note["sha"])
    assert not hasattr(N, "approve_all")


def test_the_note_over_http_is_written_read_rewritten_and_signed_one_at_a_time(conn, paper, monkeypatch):
    from fastapi.testclient import TestClient

    from engine.api import deps
    from engine.api.app import app

    child, key = paper

    def fn(conn, purpose, variables, meta=None, version=None):
        if purpose == "assessment_note_rewrite":
            return {"bullets": ["[child] is comfortable with the first part."]}
        return _good(variables["facts"])

    monkeypatch.setattr(N.llm, "generate", writer(fn))
    monkeypatch.setenv("ENGINE_KEY", "k")
    app.dependency_overrides[deps.get_conn] = lambda: (yield conn)

    class Shared:
        def __getattr__(self, name):
            return getattr(conn, name)

        def commit(self):
            pass

    monkeypatch.setattr(N.db, "connect", contextmanager(lambda: (yield Shared())))
    base = f"/child/{child}/assessment/{key}/note"
    try:
        with TestClient(app, headers={"X-Engine-Key": "k"}) as client:
            got = client.get(base).json()
            assert got["note"] is None and got["facts"]["parts"]
            r = client.post(base, json={"by": "neha"})
            assert r.status_code == 202, r.text
            assert client.get(f"/runs/{r.json()['run_id']}").json()["status"] == "ok"
            note = client.get(base).json()["note"]
            assert note["approved_by"] is None and note["words"]["where_now"]
            r = client.post(
                f"{base}/{note['id']}/rewrite", json={"by": "neha", "part": "where_now", "ask": "simpler"}
            )
            assert r.status_code == 200 and r.json()["problems"] == [], r.text
            # nothing approves the class's notes together
            assert client.post(f"/assessment/{key}/notes/approve-all", json={"by": "neha"}).status_code == 404
            note = client.get(base).json()["note"]
            r = client.post(f"{base}/{note['id']}/approve", json={"by": "neha"})
            assert r.status_code == 422, "a signature without the words' hash is refused"
            r = client.post(f"{base}/{note['id']}/approve", json={"by": "neha", "sha": "0" * 64})
            assert r.status_code == 409, r.text
            r = client.post(f"{base}/{note['id']}/approve", json={"by": "neha", "sha": note["sha"]})
            assert r.status_code == 200, r.text
            assert r.json()["note"]["approved_by"] == "neha" and r.json()["note"]["approved_at"]
    finally:
        app.dependency_overrides.clear()


def test_every_assessments_missing_notes_are_written_unsigned_and_a_true_note_is_left_alone(
    conn, paper, monkeypatch
):
    """`engine report notes` (the write-reports workflow's "assessment notes"): what the Report page's button writes,
    for every assessment at once; each note waits for an educator's signature, and a second run writes nothing."""
    from typer.testing import CliRunner

    from engine.cli import app

    child, key = paper
    monkeypatch.setattr(N.llm, "generate", writer(lambda c, p, v, **k: _good(v["facts"])))

    class Shared:
        def __getattr__(self, name):
            return getattr(conn, name)

        def commit(self):
            pass

    monkeypatch.setattr(N.db, "connect", contextmanager(lambda: (yield Shared())))
    assert key in N.assessments()
    monkeypatch.setattr(N, "assessments", lambda: [key])  # other tests' papers may sit in the same database
    r = CliRunner().invoke(app, ["report", "notes", "--by", "neha"])
    assert r.exit_code == 0, r.output
    row = _note_row(conn, child, key)
    assert row is not None and row["approved_by"] is None
    assert "note(s) written, 0 not kept" in r.output
    again = CliRunner().invoke(app, ["report", "notes", "--by", "neha"])
    assert again.exit_code == 0 and _note_row(conn, child, key)["id"] == row["id"]


def test_a_part_names_the_objectives_its_questions_lead_to_and_a_new_link_puts_an_unsigned_note_out_of_date(
    conn, paper
):
    """ADR 0197 item 9: when the curriculum links a question kind to an objective, the facts name it, so a note written
    before the link is out of date and "Write the missing notes" writes it again; a link not yet live changes nothing."""
    child, key = paper
    assert all(p["objectives"] == [] for p in N.facts(conn, child, key)["parts"])
    _kept(conn, child, key)
    t = conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
    conn.execute(
        "update item set skill_set_code = 'AN.SET' where item_key like %s", (f"an/AN-{str(child)[:8]}/%",)
    )
    lo = conn.execute(
        "select code, title from learning_objective where tenant_id = %s order by code limit 1", (t,)
    ).fetchone()
    camp = conn.execute("select id from campus where tenant_id = %s limit 1", (t,)).fetchone()["id"]
    signer = conn.execute(
        "insert into staff (tenant_id, campus_id) values (%s, %s) returning id", (t, camp)
    ).fetchone()["id"]
    link = conn.execute(
        "insert into question_objective (tenant_id, skill_set_code, template, lo_code, made_by) values"
        " (%s, 'AN.SET', 'QT.B', %s, 'linker v1') returning id",
        (t, lo["code"]),
    ).fetchone()["id"]
    assert not N.latest(conn, child, key)["note"]["out_of_date"]  # a draft link leads nowhere
    conn.execute(
        "update question_objective set status = 'live', checked_by = 'checker v1', signed_by = %s, signed_at = now()"
        " where id = %s",
        (signer, link),
    )
    parts = {p["id"]: p for p in N.facts(conn, child, key)["parts"]}
    assert parts["QT.B"]["objectives"] == [{"code": lo["code"], "title": lo["title"]}]
    assert parts["QT.A"]["objectives"] == []
    assert N.latest(conn, child, key)["note"]["out_of_date"]


def test_a_legacy_question_names_the_objective_its_rungs_skill_leads_to(conn, paper):
    """ADR 0201: a question made before skill sets (no skill set, template 'legacy') is of the kind its rung's skill and
    'legacy'; a live link on that kind names its objective in the note's facts, as `evidence_objective` counts it."""
    child, key = paper
    t = conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
    items = f"an/AN-{str(child)[:8]}/%"
    conn.execute(
        "update item set skill_set_code = null, template = 'legacy' where item_key like %s", (items,)
    )
    skill = conn.execute(
        "select s.code from item i join skill s on s.tenant_id = i.tenant_id and s.rung_code = i.rung_code"
        " where i.item_key like %s limit 1",
        (items,),
    ).fetchone()
    assert skill, "the paper's questions sit on a rung some skill holds"
    lo = conn.execute(
        "select code, title from learning_objective where tenant_id = %s order by code limit 1", (t,)
    ).fetchone()
    camp = conn.execute("select id from campus where tenant_id = %s limit 1", (t,)).fetchone()["id"]
    signer = conn.execute(
        "insert into staff (tenant_id, campus_id) values (%s, %s) returning id", (t, camp)
    ).fetchone()["id"]
    conn.execute(
        "insert into question_objective (tenant_id, skill_set_code, template, lo_code, made_by, checked_by, status,"
        " signed_by, signed_at) values (%s, %s, 'legacy', %s, 'linker v1', 'checker v1', 'live', %s, now())",
        (t, skill["code"], lo["code"], signer),
    )
    parts = N.facts(conn, child, key)["parts"]
    assert parts and all(p["objectives"] == [{"code": lo["code"], "title": lo["title"]}] for p in parts)
