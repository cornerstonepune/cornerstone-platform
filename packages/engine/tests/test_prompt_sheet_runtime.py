"""Ticket 06 (#1395): a run for a subject asks with that subject's own sheet. `llm.generate(..., subject=X)` composes the
locked core with X's active sheet (or the version named, for a draft being tried or scored); with no subject, or a
subject with no sheet for the purpose, it asks with the shared row, as before.

Maths is live: a run for NUM must send exactly the bytes main sent before the sheets, with the same model and the same
prompt row. The words are ticket 05's fixtures (`fixtures/prompts_before_sheets/`, captured from a022624e3's own code),
never made from the new code. The model is faked at the adapter's transport (`llm._dispatch`): nothing is called.
"""

import os
from pathlib import Path

import pytest

from engine.adapters import llm
from engine.core import db, prompt_sheet, settings

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs the local copy (bin/testdb)")

BEFORE = Path(__file__).parent / "fixtures" / "prompts_before_sheets"
MATHS = "NUM"
IN_SCOPE = [
    ("skill.learning-objective", 5),
    ("skill.learning-objective.validate", 5),
    ("statement_match", 2),
    ("skill.lesson", 1),
    ("skill.lesson.validate", 1),
    ("skill.question-objective", 2),
    ("skill.question-objective.validate", 2),
]


class Sent(Exception):
    """Raised by the fake transport once it has seen what would be sent: no reply is needed to read the bytes."""


@pytest.fixture
def school(monkeypatch):
    """The school with its prompts and sheets loaded, on a transaction rolled back after; the transport records what
    each call would send (the models in order, the text) and stops there."""
    sent: list[tuple[list[str], str]] = []

    def transport(models, text, *_, **__):
        sent.append((list(models), text))
        raise Sent

    monkeypatch.setattr(llm, "_dispatch", transport)
    with db.connect() as conn:
        t = conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
        settings.load_prompts(conn, t)
        prompt_sheet.load(conn, t)
        conn.execute("update config set value = 'null' where tenant_id = %s and key = 'llm.campaigns'", (t,))
        yield conn, t, sent
        conn.rollback()


def _send(conn, purpose, version=None, subject=None, sheet=None) -> None:
    with pytest.raises(Sent):
        llm.generate(conn, purpose, {}, version=version, subject=subject, sheet=sheet)


@pytest.mark.parametrize(("purpose", "version"), IN_SCOPE)
def test_a_maths_run_sends_the_bytes_main_sent_before_the_sheets_with_the_same_models(
    school, purpose, version
):
    conn, _, sent = school
    _send(conn, purpose, version, subject=MATHS)
    _send(conn, purpose, version)  # the shared row, as every caller without a subject asks
    (models, text), (shared_models, shared_text) = sent
    assert text == (BEFORE / f"{purpose}.v{version}.txt").read_text()
    assert text == shared_text
    assert models == shared_models


def test_a_maths_run_names_the_shared_prompt_row_and_the_sheet_it_composed(school):
    conn, _, _ = school
    _send(conn, "skill.lesson", 1, subject=MATHS)
    req = conn.execute(
        "select request from flow_run where flow = 'skill.lesson' order by created_at desc limit 1"
    ).fetchone()["request"]
    row = conn.execute(
        "select id::text from prompt where purpose = 'skill.lesson' and version = 1 and subject is null"
    ).fetchone()
    assert req["prompt_id"] == row["id"] and req["version"] == 1
    assert req["sheet"] == {"subject": MATHS, "version": 1}


def _a_subject_with_its_sheet(conn, t, words, active=True, version=1):
    conn.execute(
        "insert into subject (tenant_id, code, name) values (%s, 'TST', 'A test subject') on conflict do nothing",
        (t,),
    )
    conn.execute(
        "insert into prompt_sheet (tenant_id, purpose, subject, version, text, active) values (%s, 'skill.lesson',"
        " 'TST', %s, %s, %s)",
        (t, version, words, active),
    )


def test_a_run_for_another_subject_sends_the_core_with_that_subjects_active_sheet(school):
    conn, t, sent = school
    words = "Read a short poem aloud with the class, then ask what the child noticed."
    _a_subject_with_its_sheet(conn, t, words)
    _send(conn, "skill.lesson", 1, subject="TST")
    _send(conn, "skill.lesson.validate", 1, subject="TST")  # the checker reads its writer's sheet
    for _, text in sent:
        assert words in text
        assert prompt_sheet.sheet(conn, t, "skill.lesson", MATHS)["text"] not in text
    head, tail = prompt_sheet.core("skill.lesson").split(prompt_sheet.SLOT)
    assert sent[0][1].startswith(head) and sent[0][1].endswith(tail)


def test_a_draft_is_asked_with_only_when_its_version_is_named(school):
    conn, t, sent = school
    _a_subject_with_its_sheet(conn, t, "The live words.")
    _a_subject_with_its_sheet(conn, t, "The draft words.", active=False, version=2)
    _send(conn, "skill.lesson", 1, subject="TST")
    _send(conn, "skill.lesson", 1, subject="TST", sheet=2)
    assert "The live words." in sent[0][1] and "The draft words." not in sent[0][1]
    assert "The draft words." in sent[1][1]


def test_a_subject_with_no_sheet_for_the_purpose_asks_with_the_shared_row_and_a_named_sheet_that_is_missing_is_refused(
    school,
):
    conn, t, sent = school
    conn.execute(
        "insert into subject (tenant_id, code, name) values (%s, 'TS2', 'Another') on conflict do nothing",
        (t,),
    )
    _send(conn, "skill.lesson", 1, subject="TS2")
    _send(conn, "skill.lesson", 1)
    assert sent[0] == sent[1]
    with pytest.raises(llm.LLMError, match="sheet"):
        llm.generate(conn, "skill.lesson", {}, version=1, subject="TS2", sheet=3)
    assert len(sent) == 2, "nothing is sent for a sheet that is not there"
