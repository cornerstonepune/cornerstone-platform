"""Draft a notice for me (engine/desk/notice_draft.py, ADR 0257): the code's checks on a draft, the way an ask becomes a draft
with the model and speech passed in, and the seeded prompt row, eval cases and bar it needs. No model is called here; the eval
does that (`engine eval notice_draft`)."""

import json

import pytest

from engine.core import db
from engine.desk import notice_draft as nd


def test_a_good_draft_has_no_problems():
    assert (
        nd.problems(
            "Annual Day on Saturday, 10 January", "Dear parents,\n\nOur Annual Day is on **10 January**."
        )
        == []
    )


def test_each_failing_check_is_said_in_words():
    assert nd.problems("", "Dear parents.") == ["it has no title"]
    assert nd.problems("x" * (nd.MAX_TITLE + 1), "Dear parents.") == [
        f"its title is {nd.MAX_TITLE + 1} characters, more than {nd.MAX_TITLE}"
    ]
    assert nd.problems("Picnic", "") == ["it has no words"]
    assert nd.problems("Picnic", "Dear parents, the picnic is on [date].") == [
        "it left a [placeholder] to fill"
    ]
    assert nd.problems("Picnic", "w" * (nd.MAX_WORDS + 1)) == [
        f"its words are {nd.MAX_WORDS + 1} characters, more than {nd.MAX_WORDS}"
    ]


class _Conn:
    """Only the two reads `draft` makes: the school's grades and today."""

    def execute(self, sql, *_):
        class R:
            def __init__(self, rows):
                self.rows = rows

            def fetchall(self):
                return self.rows

            def fetchone(self):
                return self.rows[0]

        if "from grade" in sql:
            return R([{"name": "Grade 1"}, {"name": "Grade 2"}])
        import datetime as dt

        return R([{"d": dt.date(2026, 12, 18)}])


def test_a_spoken_ask_is_heard_then_drafted():
    seen = {}

    def model(vars_, version):
        seen.update(vars_)
        return {
            "title": "Picnic on Friday, 8 January",
            "words": "Dear parents,\n\nThe picnic is on **Friday, 8 January**.",
        }

    got = nd.draft(
        _Conn(), "t", model, lambda audio, name, terms: "picnic friday", "for K2", b"abc", "n.webm"
    )
    assert got["title"] == "Picnic on Friday, 8 January"
    assert got["heard"] == "picnic friday"
    assert seen["ask"] == "for K2\npicnic friday"
    assert seen["today"] == "Friday, 18 December 2026"
    assert seen["grades"] == "Grade 1, Grade 2"


def test_an_empty_ask_and_a_bad_draft_are_refused_in_words():
    with pytest.raises(nd.Refused, match="Say or type"):
        nd.draft(_Conn(), "t", lambda v, n: {}, lambda a, n, t: "", "  ")
    with pytest.raises(nd.Refused, match="placeholder"):
        nd.draft(
            _Conn(),
            "t",
            lambda v, n: {"title": "Picnic", "words": "On [date]."},
            lambda a, n, t: "",
            "picnic",
        )


def test_the_seed_holds_its_row_its_cases_and_its_bar():
    seed = db.REPO_ROOT / "supabase" / "seed"
    rows = [
        r for r in json.loads((seed / "prompts.json").read_text())["prompts"] if r["purpose"] == nd.PURPOSE
    ]
    assert [(r["version"], r["active"]) for r in rows] == [
        (1, False)
    ]  # made active once its eval meets the bar
    text = (seed / rows[0]["text_file"]).read_text()
    assert all(text.count(v) == 1 for v in ("{{ask}}", "{{today}}", "{{grades}}"))
    cases = json.loads((seed / "notice_draft_gold.json").read_text())["cases"]
    assert len({c["id"] for c in cases}) == len(cases) >= 5
    bars = [
        t
        for t in json.loads((seed / "thresholds.json").read_text())["thresholds"]
        if t["key"] == f"eval.{nd.PURPOSE}.passed"
    ]
    assert [b["value"] for b in bars] == [1]
