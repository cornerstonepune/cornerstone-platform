"""Draft a playbook from last year's files (engine/work/playbook_draft.py, ADR 0260): the code's checks on a draft, the reading of
files, the way files become a draft with the model passed in, the route's 503 while the prompt is inactive, and the seeded prompt
row, eval cases and bar it needs. No model is called here; the eval does that (`engine eval playbook_draft`)."""

import base64
import io
import json
import zipfile

import pytest

from engine.core import db
from engine.work import playbook_draft as pd

ROLES = ["coordinator", "class_teacher", "facilities"]
KIDS = ["Anaya", "Bhavik"]


def step(**over):
    return {
        "title": "Send the invitation",
        "role_code": "coordinator",
        "days_before": 14,
        "instructions": "Send it to parents.",
        "dos": ["Use WhatsApp"],
        "donts": [],
    } | over


def draft(*steps, name="Annual Day"):
    return {"name": name, "purpose": "", "steps": list(steps), "unclear": []}


def test_a_good_draft_passes():
    assert pd.problems(draft(step(), step(title="Thank the volunteers", days_before=-3)), ROLES, KIDS) == []


def test_a_role_the_school_does_not_have_is_refused():
    got = pd.problems(draft(step(role_code="wizard")), ROLES, KIDS)
    assert got == ["step 1 names a role the school does not have (wizard)"]
    assert pd.problems(draft(step(role_code="")), ROLES, KIDS) == [
        "step 1 names a role the school does not have (none)"
    ]


@pytest.mark.parametrize("days", [366, -61, None])
def test_days_out_of_range_are_refused(days):
    got = pd.problems(draft(step(days_before=days)), ROLES, KIDS)
    assert len(got) == 1 and got[0].startswith("step 1 has days before out of range")


def test_the_edges_of_the_range_pass():
    assert pd.problems(draft(step(days_before=365), step(days_before=-60)), ROLES, KIDS) == []


def test_more_than_forty_steps_are_refused():
    assert pd.problems(draft(*[step() for _ in range(41)]), ROLES, KIDS) == ["it has 41 steps, more than 40"]
    assert pd.problems(draft(*[step() for _ in range(40)]), ROLES, KIDS) == []


def test_empty_drafts_and_untitled_steps_are_refused():
    assert pd.problems(draft(name=""), ROLES, KIDS) == ["it has no name", "it has no steps"]
    assert pd.problems(draft(step(title="")), ROLES, KIDS) == ["step 1 has no title"]


def test_words_longer_than_the_database_keeps_are_refused():
    assert len(pd.problems(draft(step(instructions="x" * 2001)), ROLES, KIDS)) == 1
    assert len(pd.problems(draft(step(title="x" * 201)), ROLES, KIDS)) == 1
    assert len(pd.problems(draft(step(), name="x" * 121), ROLES, KIDS)) == 1


def test_a_child_s_name_is_refused_whole_words_only():
    got = pd.problems(draft(step(instructions="Anaya carries the flag.")), ROLES, KIDS)
    assert got == ["it names a child (Anaya); a playbook never does"]
    assert pd.problems(draft(step(instructions="Anayas is not her; analysis is fine.")), ROLES, KIDS) == []


def test_clean_reads_the_models_json_in_one_shape():
    got = pd.clean(
        {"name": " Fete ", "steps": [{"title": " Book ", "days_before": "7", "dos": ["a", " "]}, "junk"]}
    )
    assert got["name"] == "Fete"
    assert got["steps"] == [
        {"title": "Book", "role_code": "", "days_before": None, "instructions": "", "dos": ["a"], "donts": []}
    ]


def _docx(text: str) -> bytes:
    xml = (
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
        f"<w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>"
    )
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("word/document.xml", xml)
    return b.getvalue()


def test_files_are_read_to_text_or_refused_in_words():
    assert pd.file_text("chat.txt", b"hello  there") == "hello there"
    assert pd.file_text("a.docx", _docx("Book the hall")) == "Book the hall"
    with pytest.raises(pd.Refused, match="choose a PDF"):
        pd.file_text("a.exe", b"x")
    with pytest.raises(pd.Refused, match="could not be read"):
        pd.file_text("a.pdf", b"not a pdf")
    with pytest.raises(pd.Refused, match="no text"):
        pd.file_text("a.txt", b"   ")
    with pytest.raises(pd.Refused, match="over 4 MB"):
        pd.file_text("a.txt", b"x" * (pd.MAX_FILE + 1))
    with pytest.raises(pd.Refused, match="at least one"):
        pd.files_text([])


class _Conn:
    """Only the two reads `draft` makes: the school's roles and its children's names."""

    def execute(self, sql, *_):
        class R:
            def __init__(self, rows):
                self.rows = rows

            def fetchall(self):
                return self.rows

        if "from role" in sql:
            return R([{"code": c, "label": c.title()} for c in ROLES])
        return R([{"w": "Anaya"}, {"w": "Ash"}])


def test_files_become_a_draft_with_the_model_passed_in():
    seen = {}

    def model(vars_, version):
        seen.update(vars_)
        return draft(step()) | {"purpose": "A show."}

    got = pd.draft(_Conn(), "t", model, "Annual Day", [("chat.txt", b"Invitations 14 days before")])
    assert got["name"] == "Annual Day" and got["steps"][0]["days_before"] == 14
    assert "Invitations 14 days before" in seen["files"] and "=== FILE: chat.txt" in seen["files"]
    assert "coordinator: Coordinator" in seen["roles"] and seen["event"] == "Annual Day"


def test_a_bad_draft_or_ask_is_refused_in_words():
    ok = [("a.txt", b"x")]
    with pytest.raises(pd.Refused, match="which event"):
        pd.draft(_Conn(), "t", lambda v, n: {}, " ", ok)
    with pytest.raises(pd.Refused, match="role the school does not have"):
        pd.draft(_Conn(), "t", lambda v, n: draft(step(role_code="x")), "Fete", ok)
    with pytest.raises(pd.Refused, match="names a child"):
        pd.draft(_Conn(), "t", lambda v, n: draft(step(title="Ash leads")), "Fete", ok)


def test_the_seed_holds_its_row_its_cases_and_its_bar():
    seed = db.REPO_ROOT / "supabase" / "seed"
    rows = [
        r for r in json.loads((seed / "prompts.json").read_text())["prompts"] if r["purpose"] == pd.PURPOSE
    ]
    assert [(r["version"], r["active"]) for r in rows] == [(1, False)]  # active once its eval meets the bar
    text = (seed / rows[0]["text_file"]).read_text()
    assert all(text.count(v) == 1 for v in ("{{event}}", "{{roles}}", "{{files}}", "{{max_steps}}"))
    gold = json.loads((seed / "playbook_draft_gold.json").read_text())
    assert len({c["id"] for c in gold["cases"]}) == len(gold["cases"]) == 6
    bars = [
        t
        for t in json.loads((seed / "thresholds.json").read_text())["thresholds"]
        if t["key"] == f"eval.{pd.PURPOSE}.passed"
    ]
    assert [b["value"] for b in bars] == [1]


@pytest.fixture
def client(monkeypatch):
    from fastapi.testclient import TestClient

    from engine.api import deps
    from engine.api.app import app
    from tests import parent_desk_rows as desk

    with db.connect() as c:
        s = desk.a_desk_school(c)
        monkeypatch.setenv("TENANT_SLUG", s["slug"])
        monkeypatch.setenv("ENGINE_KEY", "test-engine-key")
        monkeypatch.setattr(
            c, "commit", lambda: None
        )  # the route commits its flow_run row; the test rolls back
        app.dependency_overrides[deps.get_conn] = lambda: c
        try:
            with TestClient(app) as cl:
                yield cl
        finally:
            app.dependency_overrides.pop(deps.get_conn, None)
            c.rollback()


def test_the_route_answers_503_while_the_prompt_is_inactive(client):
    body = {
        "event": "Annual Day",
        "files": [{"name": "a.txt", "b64": base64.b64encode(b"Send invites").decode()}],
    }
    got = client.post("/work/playbooks/draft", json=body, headers={"X-Engine-Key": "test-engine-key"})
    assert got.status_code == 503
    assert got.json()["detail"] == "Drafting is not switched on yet."


def test_the_route_refuses_in_words_before_asking_a_model(client):
    key = {"X-Engine-Key": "test-engine-key"}
    got = client.post("/work/playbooks/draft", json={"event": "Fete", "files": []}, headers=key)
    assert got.status_code == 422 and "at least one file" in got.json()["detail"]
    got = client.post(
        "/work/playbooks/draft",
        json={"event": "Fete", "files": [{"name": "a.txt", "b64": "!!"}]},
        headers=key,
    )
    assert got.status_code == 422
    assert client.post("/work/playbooks/draft", json={"event": "Fete", "files": []}).status_code in (401, 403)


def test_files_that_name_a_child_never_reach_the_model():
    asked = []
    with pytest.raises(pd.Refused, match="name 1 child"):
        pd.draft(
            _Conn(),
            "t",
            lambda v, n: asked.append(v) or draft(step()),
            "Fete",
            [("sheet.txt", b"Anaya: 4/5")],
        )
    assert asked == []
