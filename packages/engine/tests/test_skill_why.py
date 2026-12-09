"""`engine skill why <name>` prints what the checker faulted and what the maker chose, from the skill's flow_run rows."""

from psycopg.types.json import Json

from engine.checks import cli_skill
from engine.core import db


def _row(conn, flow, about, reply, hours_ago=1):
    conn.execute(
        "insert into flow_run (tenant_id, flow, trigger, status, started_at, request, result)"
        " select id, %s, 'engine:dev_eval', 'ok', now() - make_interval(hours => %s), %s, %s from tenant where slug = %s",
        (flow, hours_ago, Json({"about": about}), Json({"reply": reply}), db.tenant_slug()),
    )


def test_faults_and_choices_are_printed_with_a_count_per_rule():
    with db.connect() as conn:
        _row(conn, "skill.zzwhy", "case-1", {"choice": ["A7"], "reason": "closest topic"})
        _row(
            conn,
            "skill.zzwhy.validate",
            "case-1",
            {
                "verdict": "fail",
                "faults": [
                    {"rule": "grounded", "why": "claims a page not shown"},
                    {"rule": "tone", "why": "too stiff"},
                ],
            },
        )
        _row(
            conn,
            "skill.zzwhy.validate",
            "case-2",
            {"verdict": "fail", "faults": [{"rule": "grounded", "why": "again"}]},
        )
        _row(
            conn,
            "skill.zzwhy.validate",
            "old",
            {"verdict": "fail", "faults": [{"rule": "x", "why": "y"}]},
            hours_ago=30,
        )
        assert cli_skill.why_lines(conn, "zzwhy", 6) == [
            "case-1: chose A7",
            "  reason: closest topic",
            "case-1: fail",
            "  grounded: claims a page not shown",
            "  tone: too stiff",
            "case-2: fail",
            "  grounded: again",
            "2 x grounded",
            "1 x tone",
        ]
        assert cli_skill.why_lines(conn, "zznone", 6) == ["no zznone calls in the last 6 hours"]
        conn.rollback()


def test_a_write_skill_shows_what_it_wrote_or_why_it_was_refused():
    with db.connect() as conn:
        _row(conn, "skill.zzwrite", "case-1", {"title": "Cartons and boxes"})
        _row(conn, "skill.zzwrite", "case-2", {"_refused": "not JSON"})
        assert cli_skill.why_lines(conn, "zzwrite", 6) == [
            "case-1: wrote Cartons and boxes",
            "case-2: wrote not JSON",
        ]
        conn.rollback()


def test_a_write_reply_to_an_eval_case_shows_what_code_faulted():
    case = next(c for c in cli_skill.evals.cases(cli_skill._one("lesson"), "gold.json") if "good" in c)
    bad = {**case["good"], "keywords": ["a", "b", "c", "d", "e", "f", "g", "h"]}
    with db.connect() as conn:
        _row(conn, "skill.lesson", case["id"], bad)
        _row(conn, "skill.lesson", case["id"], case["good"])
        lines = cli_skill.why_lines(conn, "lesson", 6)
        assert [line for line in lines if line.startswith("  code:")] and len(lines) == 3, lines
        assert lines[-1] == f"{case['id']}: wrote {case['good']['title']}"
        conn.rollback()
