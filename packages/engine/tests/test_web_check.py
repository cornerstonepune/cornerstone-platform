"""The model second reader of the maths web (ADR 0225): it is sent only the objectives' words, it is scored on gold before
its verdicts count, and a link it reads is marked by the model, never by the code that made it."""

import json

from test_objective_web import world  # noqa: F401  (the fixture)

from engine.core import settings
from engine.curriculum import web, web_check

CASES = [
    web_check.Case("g1", "A", "B", "needs", "keep"),
    web_check.Case("g2", "B", "A", "needs", "send_back"),
    web_check.Case("g3", "C", "A", "needs", "send_back"),
    web_check.Case("g4", "E", "B", "same_idea", "keep"),
]


def test_the_prompt_reads_only_the_kind_grades_and_words_of_each_link():
    text = web_check.lines(
        CASES[:1], {"A": (1, "The child counts to 20."), "B": (1, "The child shows tens and ones.")}
    )
    assert (
        text
        == "id g1 | needs\n  FIRST (grade 1): The child counts to 20.\n  SECOND (grade 1): The child shows tens and ones."
    )


def test_catch_is_wrong_links_sent_back_and_clean_is_right_links_kept():
    s = web_check.score(CASES, {"g1": "keep", "g2": "send_back", "g3": "keep"})
    assert (s["catch"], s["clean"]) == (0.5, 0.5), "g3 kept wrongly; g4 had no answer, which counts wrong"
    assert s["missed"] == ["g3", "g4"]
    assert not web_check.meets(s, {"catch": 0.85, "clean": 0.85})
    assert web_check.meets(
        web_check.score(CASES, {c.id: c.expect for c in CASES}), {"catch": 0.85, "clean": 0.85}
    )


def test_the_gold_names_both_kinds_and_both_answers_and_the_bar_is_a_row():
    cfg = next(
        r
        for r in json.loads((settings.SEED / "config.json").read_text())["config"]
        if r["key"] == "curriculum.web"
    )
    check = cfg["value"]["check"]
    cases = json.loads((settings.SEED / check["gold"]).read_text())["cases"]
    assert {c["expect"] for c in cases} == {"keep", "send_back"}
    assert {c["kind"] for c in cases} == {"needs", "same_idea"}
    assert len({(c["from"], c["to"], c["kind"]) for c in cases}) == len(cases), "no case twice"
    assert set(check["bar"]) == {"catch", "clean"}


def test_reading_asks_in_batches_and_keeps_only_the_batch_s_own_answers(world, monkeypatch):  # noqa: F811
    c, t, _, codes = world
    asked = []

    def fake(conn, purpose, variables, version=None, meta=None, about=None, **_):
        asked.append(variables["links"])
        meta["model"] = "gemini-test"
        ids = [line.split()[1] for line in variables["links"].splitlines() if line.startswith("id ")]
        return {
            "verdicts": [{"id": i, "verdict": "keep", "why": "ok"} for i in ids]
            + [{"id": "stray", "verdict": "keep", "why": "x"}]
        }

    monkeypatch.setattr(web_check.llm, "generate", fake)
    monkeypatch.setattr(c, "commit", lambda: None)  # read keeps each paid answer; here the fixture rolls back
    cases = [web_check.Case(f"g{i}", codes["B"], codes["A"], "needs") for i in range(5)]
    verdict, _, models = web_check.read(c, t, cases, 2, 1)
    assert len(asked) == 3 and set(verdict) == {f"g{i}" for i in range(5)} and models == {"gemini-test"}
    assert all("FIRST (grade" in a for a in asked)


def test_apply_marks_each_link_by_the_model_never_by_its_maker(world):  # noqa: F811
    c, t, w, _ = world
    run, _ = web.apply(c, t, w, "tester@example.com")
    ids = [
        r["id"]
        for r in c.execute(
            "select id::text as id from objective_link where run_id = %s order by id", (run,)
        ).fetchall()
    ]
    verdict = {ids[0]: "send_back", **{i: "keep" for i in ids[1:]}}
    n = web_check.apply(c, verdict, {"gemini-test"}, "tester@example.com")
    assert n == {"checked": len(ids) - 1, "sent_back": 1}
    rows = c.execute("select status, checked_by from objective_link where run_id = %s", (run,)).fetchall()
    assert {r["checked_by"] for r in rows} == {"model:gemini-test"}
    assert sorted(r["status"] for r in rows).count("sent_back") == 1
    assert web_check.apply(c, verdict, {"gemini-test"}, "tester@example.com") == {
        "checked": 0,
        "sent_back": 0,
    }, "read once"
    assert (
        c.execute(
            "select count(*) n from objective_link where run_id = %s and status = 'proposed'", (run,)
        ).fetchone()["n"]
        == 0
    )


def test_apply_needs_who_and_the_active_prompt():
    import typer
    from typer.testing import CliRunner

    app = typer.Typer()
    web_check.register(app)
    # wide and plain, as tests/test_cli.py: on CI's 80 columns rich wrapped the message inside its box (nightly 19 Dec)
    r = CliRunner().invoke(
        app,
        ["--strand", "X", "--apply", "--by", "a@b.c", "--version", "1"],
        env={"NO_COLOR": "1", "TERM": "dumb", "COLUMNS": "200"},
    )
    assert r.exit_code != 0 and "--apply needs --by and the active prompt" in r.output
