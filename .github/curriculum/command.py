"""The fixed commands the `curriculum run` workflow runs on the server, from its one choice (RUN in the environment).

Nobody can run the K2 drafting commands on the box by hand, so a manual workflow does, and only these: no free text
reaches a shell. The run is a choice checked against RUNS below; the person who dispatched it is looked up in the
repository variable CURRICULUM_STAFF (a JSON map of GitHub login to staff email, kept outside git) and the email is
checked before it is quoted; the stage a command spends from, the money it may spend and the order of the stages are
the engine's (adapters/llm_budget.py, the config row llm.campaigns), so nothing here can raise a limit. A run that spends
nothing says so. Tested by packages/engine/tests/test_curriculum_run_command.py."""

import json
import os
import re
import shlex
import sys

EMAIL = re.compile(
    r"^[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$"
)
BY = "{by}"  # where the dispatcher's email goes; the only substitution
CHECK_KEY = "import os; print(bool(os.getenv('ANTHROPIC_API_KEY')))"  # True or False: never the key
RUNS = {
    "key": {"spends": False, "commands": [["python", "-c", CHECK_KEY]]},
    "load_settings": {"spends": False, "commands": [["engine", "load", "--settings"]]},
    "frameworks": {
        "spends": False,
        "commands": [
            ["engine", "frameworks", "load"],
            ["engine", "frameworks", "cambridge-words", "--apply"],
        ],
    },
    "skill_forecast": {
        "spends": False,
        "commands": [["engine", "skill", "eval", "all", "--estimate"]],
    },
    "chain_forecast": {
        "spends": False,
        "commands": [
            ["engine", "curriculum", "chain-link", k, "--estimate"]
            for k in ("capability", "skill_lo", "topic")
        ],
    },
    # the capability fill with the model skill off (Nimish, 17 Nov, #775): code's subject default, low, no call, nothing spent
    "capability_default": {
        "spends": False,
        "commands": [
            [
                "engine",
                "curriculum",
                "chain-link",
                "capability",
                "--code-only",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    "capability_link": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "chain-link",
                "capability",
                "--stage",
                "draft",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    "skill_link_lo": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "chain-link",
                "skill_lo",
                "--stage",
                "draft",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    "topic_fold": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "chain-link",
                "topic",
                "--stage",
                "draft",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    # the real objective run (Nimish, 18 Nov, #775): the learning-objective skill writes a grade's not-yet-objectives as the machine's,
    # undoable whole by `revert-seed`. The engine forecasts it by code and stops at 1.3 times the forecast.
    "lo_write_forecast": {
        "spends": False,
        "commands": [["engine", "curriculum", "lo-write", "--estimate"]],
    },
    "lo_write": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "lo-write",
                "--stage",
                "draft",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    # 9 Dec night: the 36 Cambridge gap objectives (stmt_gaps run c9308a20) reworded per grade, not every grade's lines at once
    "lo_write_forecast_g1_4": {
        "spends": False,
        "commands": [
            ["engine", "curriculum", "lo-write", "--grade", g, "--estimate"]
            for g in ("G1", "G2", "G3", "G4")
        ],
    },
    "lo_write_g1": {
        "spends": True,
        "commands": [
            ["engine", "curriculum", "lo-write", "--grade", "G1", "--stage", "draft", "--apply", "--by", BY]
        ],
    },
    "lo_write_g2": {
        "spends": True,
        "commands": [
            ["engine", "curriculum", "lo-write", "--grade", "G2", "--stage", "draft", "--apply", "--by", BY]
        ],
    },
    "lo_write_g3": {
        "spends": True,
        "commands": [
            ["engine", "curriculum", "lo-write", "--grade", "G3", "--stage", "draft", "--apply", "--by", BY]
        ],
    },
    "lo_write_g4": {
        "spends": True,
        "commands": [
            ["engine", "curriculum", "lo-write", "--grade", "G4", "--stage", "draft", "--apply", "--by", BY]
        ],
    },
    # the held half of every skill that has one (a skill with only tune cases is skipped and said so)
    # the answers the activity skill's gold cases lack: the engine writes, code and the validator check, passing ones are kept
    # what is live, read from the database: counts only, no model, no write
    "curriculum_counts": {
        "spends": False,
        "commands": [["engine", "curriculum", "counts"]],
    },
    # Nimish, 10 Dec: a level for every old paper's question (estimated, marked; `--revert` takes them off)
    "legacy_levels_dry": {
        "spends": False,
        "commands": [["engine", "legacy", "levels"]],
    },
    "legacy_levels_apply": {
        "spends": False,
        "commands": [["engine", "legacy", "levels", "--apply"]],
    },
    "skill_goods_forecast": {
        "spends": False,
        "commands": [["engine", "skill", "seed-goods", "activity", "--estimate"]],
    },
    # the ceilings are rupees the engine enforces: a call that could cross one is never made (Nimish approved ₹386 for this
    # step; ₹43 of it went in a run a deploy killed, 16 Nov)
    # ₹450 for what is left after the first run kept 15 of 58 and stopped at ₹343 (orchestrator, 17 Nov); the probe is a few cases only: it
    # stores and prints why they were refused, so the cause is fixed before the rest is paid for
    "skill_goods": {
        "spends": True,
        "commands": [["engine", "skill", "seed-goods", "activity", "--max-inr", "450"]],
    },
    "skill_goods_probe": {
        "spends": True,
        "commands": [["engine", "skill", "seed-goods", "activity", "--max-inr", "40"]],
    },
    # the held half of the four skills that need no answers written first, then activity alone (₹140). The four first ran at ₹784 and spent ₹609
    # on measures that scored the harness; the re-run is ₹600 (orchestrator, 17 Nov)
    "skill_eval_four": {
        "spends": True,
        "commands": [
            [
                "engine",
                "skill",
                "eval",
                "learning-objective,capability-link,placement,skill-link",
            ]
            + ["--split", "held", "--max-inr", "600"]
        ],
    },
    "skill_eval_activity": {
        "spends": True,
        "commands": [
            [
                "engine",
                "skill",
                "eval",
                "activity",
                "--split",
                "held",
                "--max-inr",
                "140",
            ]
        ],
    },
    "skill_eval": {
        "spends": True,
        "commands": [
            ["engine", "skill", "eval", "all", "--split", "held", "--max-inr", "924"]
        ],
    },
    # one skill at a time, so a new prompt version is scored alone: the TUNE half (what a prompt is changed on) and the HELD half (what
    # scores it). Ceilings: about a fifth over the forecast of each skill's half (orchestrator, 17 Nov: ₹600 at most per re-score round).
    # tune_four is the one round on all four; a skill's own runs follow as its versions are made.
    "skill_tune_four": {
        "spends": True,
        "commands": [
            [
                "engine",
                "skill",
                "eval",
                "learning-objective,capability-link,placement,skill-link",
            ]
            + ["--split", "tune", "--max-inr", "600"]
        ],
    },
    "skill_tune_lo": {
        "spends": True,
        "commands": [
            [
                "engine",
                "skill",
                "eval",
                "learning-objective",
                "--split",
                "tune",
                "--max-inr",
                "400",
            ]
        ],
    },
    "skill_held_lo": {
        "spends": True,
        "commands": [
            [
                "engine",
                "skill",
                "eval",
                "learning-objective",
                "--split",
                "held",
                "--max-inr",
                "400",
            ]
        ],
    },
    "skill_tune_cl": {
        "spends": True,
        "commands": [
            [
                "engine",
                "skill",
                "eval",
                "capability-link",
                "--split",
                "tune",
                "--max-inr",
                "200",
            ]
        ],
    },
    "skill_held_cl": {
        "spends": True,
        "commands": [
            [
                "engine",
                "skill",
                "eval",
                "capability-link",
                "--split",
                "held",
                "--max-inr",
                "200",
            ]
        ],
    },
    "skill_tune_pl": {
        "spends": True,
        "commands": [
            [
                "engine",
                "skill",
                "eval",
                "placement",
                "--split",
                "tune",
                "--max-inr",
                "160",
            ]
        ],
    },
    "skill_held_pl": {
        "spends": True,
        "commands": [
            [
                "engine",
                "skill",
                "eval",
                "placement",
                "--split",
                "held",
                "--max-inr",
                "160",
            ]
        ],
    },
    "skill_tune_sl": {
        "spends": True,
        "commands": [
            [
                "engine",
                "skill",
                "eval",
                "skill-link",
                "--split",
                "tune",
                "--max-inr",
                "100",
            ]
        ],
    },
    "skill_held_sl": {
        "spends": True,
        "commands": [
            [
                "engine",
                "skill",
                "eval",
                "skill-link",
                "--split",
                "held",
                "--max-inr",
                "100",
            ]
        ],
    },
    "forecast": {
        "spends": False,
        "commands": [
            [
                "engine",
                "curriculum",
                "draft",
                "--stage",
                "dev_eval",
                "--dev",
                "--dry-run",
            ],
            [
                "engine",
                "curriculum",
                "draft",
                "--stage",
                "dev_eval",
                "--dev",
                "--use-kept",
                "--dry-run",
            ],
            ["engine", "curriculum", "draft", "--stage", "draft", "--dry-run"],
            ["engine", "curriculum", "materials", "--stage", "draft", "--dry-run"],
            [
                "engine",
                "curriculum",
                "propose",
                "--version",
                "3",
                "--validate-version",
                "2",
                "--kind",
                "skill",
                "--estimate",
            ],
            ["engine", "timetable", "match", "--estimate"],
            ["engine", "curriculum", "lo-match", "--estimate"],
            ["engine", "timetable", "author", "--estimate"],
        ],
    },
    "map_probe": {
        "spends": True,
        "commands": [["engine", "curriculum", "map-probe", "--version", "3"]],
    },
    "map_dev": {
        "spends": True,
        "commands": [
            [
                "engine",
                "eval",
                "curriculum_map",
                "--dev",
                "--version",
                "3",
                "--validate-version",
                "2",
            ]
        ],
    },
    "map_replay": {
        "spends": False,
        "commands": [["engine", "curriculum", "map-replay"]],
    },
    "map_replay_held_out": {
        "spends": False,
        "commands": [["engine", "curriculum", "map-replay", "--stage", "held_out"]],
    },
    "checkers": {
        "spends": False,
        "commands": [["engine", "curriculum", "checkers", "--stage", "dev_eval"]],
    },
    "draft_replay": {
        "spends": False,
        "commands": [["engine", "curriculum", "draft-replay", "--stage", "dev_eval"]],
    },
    "draft_record": {
        "spends": False,
        "commands": [
            ["engine", "curriculum", "draft-record", "--stage", "dev_eval", "--by", BY],
            ["engine", "curriculum", "draft-record", "--stage", "draft", "--by", BY],
        ],
    },
    "curriculum_apply": {
        "spends": False,
        "commands": [
            [
                "engine",
                "curriculum",
                "apply",
                "--kind",
                "page_part",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    "draft_dev": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "draft",
                "--stage",
                "dev_eval",
                "--dev",
                "--by",
                BY,
            ]
        ],
    },
    "draft_dev_kept": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "draft",
                "--stage",
                "dev_eval",
                "--dev",
                "--use-kept",
                "--by",
                BY,
            ]
        ],
    },
    "map_held_out": {
        "spends": True,
        "commands": [
            [
                "engine",
                "eval",
                "curriculum_map",
                "--version",
                "3",
                "--validate-version",
                "2",
            ]
        ],
    },
    "map_why": {"spends": False, "commands": [["engine", "curriculum", "map-why"]]},
    "map_propose": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "propose",
                "--stage",
                "draft",
                "--version",
                "3",
                "--validate-version",
                "2",
                "--kind",
                "skill",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    # CP-48 K2 fill (Nimish, 13 Nov: no queue, a machine link is marked and revertible)
    "map_propose_objectives": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "propose",
                "--stage",
                "draft",
                "--version",
                "3",
                "--validate-version",
                "2",
                "--kind",
                "objective",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    "map_lo_skills": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "propose",
                "--stage",
                "draft",
                "--version",
                "3",
                "--validate-version",
                "2",
                "--kind",
                "lo_skill",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    "plan_match_gold": {
        "spends": True,
        "commands": [
            [
                "engine",
                "timetable",
                "match",
                "--gold",
                "--version",
                "1",
                "--stage",
                "draft",
            ]
        ],
    },
    "plan_match": {
        "spends": True,
        "commands": [
            [
                "engine",
                "timetable",
                "match",
                "--version",
                "1",
                "--stage",
                "draft",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    # CP-51: objectives no activity ties to one skill; gold scores the prompt first, then the run records proposals
    "lo_match_gold": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "lo-match",
                "--gold",
                "--version",
                "1",
                "--stage",
                "draft",
            ]
        ],
    },
    "lo_match": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "lo-match",
                "--version",
                "1",
                "--stage",
                "draft",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    # CP-54: outside statements held against the school's objectives (any grade): the prompt against the earlier links first,
    # then a sample of 40 shown, writing nothing; the whole run is added only once a person has judged the sample
    "stmt_match_gold": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "stmt-match",
                "--gold",
                "--version",
                "1",
                "--stage",
                "draft",
            ]
        ],
    },
    "stmt_match_sample": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "stmt-match",
                "--sample",
                "40",
                "--version",
                "1",
                "--stage",
                "draft",
            ]
        ],
    },
    "stmt_match_gold_v2": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "stmt-match",
                "--gold",
                "--version",
                "2",
                "--stage",
                "draft",
            ]
        ],
    },
    "stmt_match_sample_v2": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "stmt-match",
                "--sample",
                "40",
                "--version",
                "2",
                "--stage",
                "draft",
            ]
        ],
    },
    # CP-54: the whole pass, only after a person has judged the sample; one run of machine links, undone whole by --revert
    "stmt_match_all_v1": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "stmt-match",
                "--version",
                "1",
                "--stage",
                "draft",
                "--max-inr",
                "400",
                "--max-refused",
                "0.02",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    "stmt_match_all_v2": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "stmt-match",
                "--version",
                "2",
                "--stage",
                "draft",
                "--max-inr",
                "400",
                "--max-refused",
                "0.02",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    "stmt_match_g2": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "stmt-match",
                "--version",
                "2",
                "--framework",
                "CAM-PRI-MAT-0096",
                "--band",
                "G2",
                "--stage",
                "draft",
                "--max-inr",
                "100",
                "--max-refused",
                "0.02",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    # #1346: the statements no objective of their level's grades holds, each given an objective in its home band; no call
    "stmt_gaps_dry": {
        "spends": False,
        "commands": [
            ["engine", "curriculum", "stmt-gaps", "--framework", "CAM-PRI-MAT-0096"]
        ],
    },
    "stmt_gaps": {
        "spends": False,
        "commands": [
            [
                "engine",
                "curriculum",
                "stmt-gaps",
                "--framework",
                "CAM-PRI-MAT-0096",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    # ADR 0195 item 3 + A6: Nimish 9 Dec 13:34 UTC "ensure that all questions are tagged properly" (G1-G4 maths); score first
    "skill_eval_question_objective": {
        "spends": True,
        "commands": [
            [
                "engine",
                "skill",
                "eval",
                "question-objective",
                "--split",
                "held",
                "--max-inr",
                "175",
            ]
        ],
    },
    # the lesson skill's score before it may go live (ADR 0195 A6; B2: 36 of 40 planted caught, at most 4 good refused)
    "skill_eval_lesson": {
        "spends": True,
        "commands": [["engine", "skill", "eval", "lesson", "--max-inr", "800"]],
    },
    "lessons_estimate": {
        "spends": False,
        "commands": [
            ["engine", "curriculum", "lessons", "--grade", g, "--estimate"]
            for g in ("G1", "G2", "G3", "G4")
        ],
    },
    # Each grade's lessons, one run each (Nimish 9 Dec 17:19 UTC: about Rs 10,000 shared; lessons get about Rs 8,000 with scoring, caps scaled to each grade's objectives). Machine lessons,
    # checked, never signed: no person. The first 30 G2 lessons made are the blind sample the signer reads (ADR 0195 B1).
    "lessons_g1": {
        "spends": True,
        "commands": [["engine", "curriculum", "lessons", "--grade", "G1", "--max-rupees", "2000", "--stage", "draft"]],
    },
    "lessons_g2": {
        "spends": True,
        "commands": [["engine", "curriculum", "lessons", "--grade", "G2", "--max-rupees", "2200", "--stage", "draft"]],
    },
    "lessons_sample_g2": {
        "spends": False,
        "commands": [["engine", "curriculum", "lessons-sample", "--grade", "G2"]],
    },
    "lessons_g3": {
        "spends": True,
        "commands": [["engine", "curriculum", "lessons", "--grade", "G3", "--max-rupees", "1500", "--stage", "draft"]],
    },
    "lessons_g4": {
        "spends": True,
        "commands": [["engine", "curriculum", "lessons", "--grade", "G4", "--max-rupees", "1500", "--stage", "draft"]],
    },
    # ADR 0195 amendment (Nimish, 9 Dec 2026): the named signer alone makes checked lessons live, marked pre-educator
    "lessons_sign_g1": {
        "spends": False,
        "commands": [["engine", "curriculum", "lessons-sign", "--grade", "G1", "--by", BY]],
    },
    "lessons_sign_g2": {
        "spends": False,
        "commands": [["engine", "curriculum", "lessons-sign", "--grade", "G2", "--by", BY]],
    },
    # ADR 0202 amendment (Nimish, 10 Dec 2026): he read the G2 drafts pack whole and passed it; they go live too
    "lessons_sign_read_g2": {
        "spends": False,
        "commands": [["engine", "curriculum", "lessons-sign", "--grade", "G2", "--by", BY, "--read-drafts"]],
    },
    # ADR 0202 amendment 2 (Nimish, 10 Dec 2026, 21:44 IST): "instill into the database. you have my permission"
    **{
        f"lessons_sign_drafts_g{n}": {
            "spends": False,
            "commands": [["engine", "curriculum", "lessons-sign", "--grade", f"G{n}", "--by", BY, "--read-drafts"]],
        }
        for n in (1, 2, 3, 4)
    },
    # Sheet v3 (writer notes for the top refusal causes, 11 Dec): ten objectives the checks refused on 10 Dec, one or more
    # per cause, written again before the full retry; the bar is 6 of 10 passing with the checks unchanged
    "lessons_retry_sample": {
        "spends": True,
        "commands": [
            ["engine", "curriculum", "lessons", "--grade", g, "--lo", lo, "--max-rupees", "60", "--stage", "draft"]
            for g, lo in (
                ("G2", "LO-G2-0555"), ("G1", "LO-G1-0058"), ("G3", "LO-G3-0950"), ("G2", "LO-G2-N005"), ("G1", "LO-G1-0063"),
                ("G1", "LO-G1-0030"), ("G3", "LO-G3-0934"), ("G1", "LO-G1-0024"), ("G1", "LO-G1-0038"), ("G3", "LO-G3-0953"),
            )
        ],
    },
    # Writer fix 2 (code_retries, 11 Dec): ten other objectives refused on 10 Dec (6 by code, 4 by the checker, as the
    # refusals ran); the full retry runs only if 6 of 10 pass with the checks unchanged
    "lessons_retry_sample2": {
        "spends": True,
        "commands": [
            ["engine", "curriculum", "lessons", "--grade", g, "--lo", lo, "--max-rupees", "60", "--stage", "draft"]
            for g, lo in (
                ("G4", "LO-G4-1377"), ("G2", "LO-G2-0535"), ("G2", "LO-G2-0508"), ("G1", "LO-G1-N006"), ("G4", "LO-G4-1362"),
                ("G2", "LO-G2-0556"), ("G3", "LO-G3-0989"), ("G2", "LO-G2-0533"), ("G3", "LO-G3-0945"), ("G1", "LO-G1-N242"),
            )
        ],
    },
    "lessons_sign_g3": {
        "spends": False,
        "commands": [["engine", "curriculum", "lessons-sign", "--grade", "G3", "--by", BY]],
    },
    "lessons_sign_g4": {
        "spends": False,
        "commands": [["engine", "curriculum", "lessons-sign", "--grade", "G4", "--by", BY]],
    },
    "link_questions_estimate": {
        "spends": False,
        "commands": [
            ["engine", "curriculum", "link-questions", "--grade", g, "--estimate"]
            for g in ("G1", "G2", "G3", "G4")
        ],
    },
    "link_questions_g1": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "link-questions",
                "--grade",
                "G1",
                "--max-rupees",
                "300",
                "--stage",
                "draft",
            ]
        ],
    },
    "link_questions_g2": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "link-questions",
                "--grade",
                "G2",
                "--max-rupees",
                "300",
                "--stage",
                "draft",
            ]
        ],
    },
    "link_questions_g3": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "link-questions",
                "--grade",
                "G3",
                "--max-rupees",
                "300",
                "--stage",
                "draft",
            ]
        ],
    },
    "link_questions_g4": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "link-questions",
                "--grade",
                "G4",
                "--max-rupees",
                "300",
                "--stage",
                "draft",
            ]
        ],
    },
    # #1375: names the dispatcher as the maths signer (config curriculum.signer.NUM), refused when someone else is named
    "curriculum_signer_maths": {
        "spends": False,
        "commands": [["engine", "curriculum", "signer", "--by", BY]],
    },
    # #1360: sign one grade's maths links and question tags in the signer's name (the same as the sign-off page's Sign)
    "curriculum_sign_g1": {
        "spends": False,
        "commands": [
            [
                "engine",
                "curriculum",
                "sign-off",
                "--grade",
                "G1",
                "--drop-odd",
                "--by",
                BY,
            ]
        ],
    },
    "curriculum_sign_g2": {
        "spends": False,
        "commands": [
            [
                "engine",
                "curriculum",
                "sign-off",
                "--grade",
                "G2",
                "--drop-odd",
                "--by",
                BY,
            ]
        ],
    },
    "curriculum_sign_g3": {
        "spends": False,
        "commands": [
            [
                "engine",
                "curriculum",
                "sign-off",
                "--grade",
                "G3",
                "--drop-odd",
                "--by",
                BY,
            ]
        ],
    },
    "curriculum_sign_g4": {
        "spends": False,
        "commands": [
            [
                "engine",
                "curriculum",
                "sign-off",
                "--grade",
                "G4",
                "--drop-odd",
                "--by",
                BY,
            ]
        ],
    },
    # #1366: units by code from the school's unit headings (no call); dry first
    "units_dry": {
        "spends": False,
        "commands": [
            ["engine", "curriculum", "units", "--grade", g]
            for g in ("G1", "G2", "G3", "G4")
        ],
    },
    "units_apply": {
        "spends": False,
        "commands": [
            ["engine", "curriculum", "units", "--grade", g, "--apply", "--by", BY]
            for g in ("G1", "G2", "G3", "G4")
        ],
    },
    # ADR 0223: the maths web (objective links) proposed by code, no model; dry first, check reads the standing links
    "web_dry": {
        "spends": False,
        "commands": [["engine", "curriculum", "web", "--strand", "NUM.place_value_add_subtract"]],
    },
    "web_apply": {
        "spends": False,
        "commands": [["engine", "curriculum", "web", "--strand", "NUM.place_value_add_subtract", "--apply", "--by", BY]],
    },
    "web_check": {
        "spends": False,
        "commands": [["engine", "curriculum", "web", "--strand", "NUM.place_value_add_subtract", "--check"]],
    },
    # ADR 0225: the model second reader of the web (Gemini free tier first; only objective words are sent): gold score, dry, apply
    "web_check_gold": {
        "spends": True,
        "commands": [["engine", "curriculum", "web-check", "--strand", "NUM.place_value_add_subtract", "--gold", "--version", "1", "--stage", "draft", "--by", BY]],
    },
    "web_check_dry": {
        "spends": True,
        "commands": [["engine", "curriculum", "web-check", "--strand", "NUM.place_value_add_subtract", "--version", "1", "--stage", "draft", "--by", BY]],
    },
    "web_check_apply": {
        "spends": True,
        "commands": [["engine", "curriculum", "web-check", "--strand", "NUM.place_value_add_subtract", "--apply", "--stage", "draft", "--by", BY]],
    },
    # ADR 0224: each answered question to one objective by its own numbers and words (no call); dry first
    "retag_dry": {"spends": False, "commands": [["engine", "curriculum", "retag"]]},
    "retag_apply": {"spends": False, "commands": [["engine", "curriculum", "retag", "--apply", "--by", BY]]},
    # the shape, time, data and length questions (ADR 0244, 0245): bank filled by code, type approved, levels confirmed,
    # kinds linked to their objectives, in the dispatcher's name (Nimish, 16 Dec: "put it live"); no model, nothing spent
    "shapes_dry": {"spends": False, "commands": [["engine", "curriculum", "shapes-live"]]},
    "shapes_live": {"spends": False, "commands": [["engine", "curriculum", "shapes-live", "--apply", "--by", BY]]},
    # #1364: the checker's faults and the maker's picks of the last hours (reads only)
    "skill_why_lesson": {
        "spends": False,
        "commands": [["engine", "skill", "why", "lesson", "--hours", "6"]],
    },
    "skill_why_question_objective": {
        "spends": False,
        "commands": [["engine", "skill", "why", "question-objective", "--hours", "6"]],
    },
    # the objective checker refused 17 of 44 good objectives in skill_held_lo (10 Dec 12:34 UTC, clean 0.61): read why before a re-score
    "skill_why_lo": {
        "spends": False,
        "commands": [["engine", "skill", "why", "learning-objective", "--hours", "30"]],
    },
    "stmt_match_g2_redo": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "stmt-match",
                "--revert",
                "4a06878e-e92b-47b5-abdd-de3420a5987b",
            ],
            [
                "engine",
                "curriculum",
                "stmt-match",
                "--version",
                "2",
                "--framework",
                "CAM-PRI-MAT-0096",
                "--band",
                "G2",
                "--stage",
                "draft",
                "--max-inr",
                "200",
                "--max-refused",
                "0.05",
                "--apply",
                "--by",
                BY,
            ],
        ],
    },
    # 9 Dec: Nimish "set up math for grade 1-4"; same band run as G2 (#1341), drafts only
    "stmt_match_g1": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "stmt-match",
                "--version",
                "2",
                "--framework",
                "CAM-PRI-MAT-0096",
                "--band",
                "G1",
                "--stage",
                "draft",
                "--max-inr",
                "250",
                "--max-refused",
                "0.05",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    # 9 Dec: Nimish "set up math for grade 1-4"; same band run as G2 (#1341), drafts only
    "stmt_match_g3": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "stmt-match",
                "--version",
                "2",
                "--framework",
                "CAM-PRI-MAT-0096",
                "--band",
                "G3",
                "--stage",
                "draft",
                "--max-inr",
                "250",
                "--max-refused",
                "0.05",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    # 9 Dec: Nimish "set up math for grade 1-4"; same band run as G2 (#1341), drafts only
    "stmt_match_g4": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "stmt-match",
                "--version",
                "2",
                "--framework",
                "CAM-PRI-MAT-0096",
                "--band",
                "G4",
                "--stage",
                "draft",
                "--max-inr",
                "250",
                "--max-refused",
                "0.05",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    # CP-52: the planner lines the match answered none: routine, or a new activity of the machine's
    "plan_author_gold": {
        "spends": True,
        "commands": [
            [
                "engine",
                "timetable",
                "author",
                "--gold",
                "--version",
                "1",
                "--stage",
                "draft",
            ]
        ],
    },
    "plan_author": {
        "spends": True,
        "commands": [
            [
                "engine",
                "timetable",
                "author",
                "--version",
                "1",
                "--stage",
                "draft",
                "--apply",
                "--by",
                BY,
            ]
        ],
    },
    "map_apply": {
        "spends": False,
        "commands": [
            [
                "engine",
                "curriculum",
                "apply",
                "--kind",
                k,
                "--fill",
                "--apply",
                "--by",
                BY,
            ]
            for k in ("skill", "skill_offer", "objective", "lo_skill")
        ],
    },
    "draft_tranche": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "draft",
                "--stage",
                "draft",
                "--tranche",
                "--by",
                BY,
            ]
        ],
    },
    "draft_all": {
        "spends": True,
        "commands": [["engine", "curriculum", "draft", "--stage", "draft", "--by", BY]],
    },
    "materials_all": {
        "spends": True,
        "commands": [
            ["engine", "curriculum", "materials", "--stage", "draft", "--by", BY]
        ],
    },
    # CP-83/84: the materials notes of every grade into the catalogue, in three clicks: what it would cost (nothing is called), the split (the
    # model only proposes: a proposal is written to the ledger and changes no list), then the ones that passed their checks made real and each
    # item given its category (a person's category is never touched; `review` says what still waits for a person)
    "materials_forecast": {
        "spends": False,
        "commands": [
            [
                "engine",
                "curriculum",
                "materials",
                "--stage",
                "draft",
                "--band",
                "all",
                "--dry-run",
            ]
        ],
    },
    "materials_bands": {
        "spends": True,
        "commands": [
            [
                "engine",
                "curriculum",
                "materials",
                "--stage",
                "draft",
                "--band",
                "all",
                "--by",
                BY,
            ]
        ],
    },
    "materials_apply": {
        "spends": False,
        "commands": [
            [
                "engine",
                "curriculum",
                "apply",
                "--kind",
                "material",
                "--apply",
                "--by",
                BY,
            ],
            ["engine", "materials", "categorise"],
        ],
    },
    # CP-84: the catalogue's items that are one thing written twice ("flash card", "flashcard"): what would be made one (nothing is changed), then the merge.
    # Neither calls a model; the merge keeps one history row each and leaves an item with stock recorded for a person.
    "materials_merge_preview": {
        "spends": False,
        "commands": [["engine", "materials", "merge", "--dry-run"]],
    },
    "materials_merge": {
        "spends": False,
        "commands": [["engine", "materials", "merge"]],
    },
    "review": {"spends": False, "commands": [["engine", "curriculum", "review"]]},
    # CP-48: each link of K2's chain, n of m (read only)
    "chain": {"spends": False, "commands": [["engine", "chain"]]},
    # the screens go on by a logged, signed command, never by hand on live (10 Nov, the founder: all screens on)
    "switch_status": {
        "spends": False,
        "commands": [["engine", "read", "voice", "status"]],
    },
    "switch_screens_on": {
        "spends": False,
        "commands": [
            ["engine", "read", "voice", "switch", "screens", "on", "--by", BY],
            ["engine", "read", "voice", "switch", "timetable", "on", "--by", BY],
            ["engine", "read", "voice", "switch", "curriculum", "on", "--by", BY],
        ],
    },
    # a child's voice reaches a speech service once this is on: its own run, so it is never part of another
    "switch_recording_on": {
        "spends": False,
        "commands": [
            ["engine", "read", "voice", "switch", "recording", "on", "--by", BY]
        ],
    },
}


# The engine commands the other workflows start in the container with `docker exec` (the first word after `engine`), by workflow file. They are
# killed by a deploy as a curriculum run is, so the deploy waits for them too; test_deploy.py reads every workflow that execs into the engine
# and fails for a command this table does not name, so a new one cannot be forgotten.
WORKFLOW_RUNS = {
    "bank-alerts.yml": ["fees"],
    "receipt-emails.yml": ["fees"],
    "care-carry.yml": ["fees"],
    "month-charges.yml": ["fees"],
    "engine-eval.yml": ["eval"],
    "reader-ink.yml": ["read"],
    "timetable-run.yml": ["timetable"],
    "write-reports.yml": ["report"],
}


def watched() -> list[str]:
    """The engine commands a deploy must not cut off: the first word after `engine` of every command above and of WORKFLOW_RUNS, but `load` (quick,
    and a deploy runs it itself). deploy-engine.yml waits for these to finish before it replaces the engine (deploy/commands_running.py);
    taken from the lists, a run added to either is waited for with no other change."""
    own = {
        c[1]
        for run in RUNS.values()
        for c in run["commands"]
        if c[0] == "engine" and len(c) > 1
    }
    return sorted(
        (own | {w for words in WORKFLOW_RUNS.values() for w in words}) - {"load"}
    )


def person(actor: str, staff: str) -> str:
    """The dispatcher's staff email, from the variable; refuses, in words, anyone not on it or an email with shell in it."""
    try:
        mapping = json.loads(staff) if staff.strip() else {}
    except ValueError:
        mapping = {}
    email = mapping.get(actor) if isinstance(mapping, dict) else None
    if not isinstance(email, str) or not email:
        sys.exit(
            f"{actor or 'nobody'} is not on the list in the repository variable CURRICULUM_STAFF"
        )
    if not EMAIL.fullmatch(email):
        sys.exit(f"the entry for {actor} in CURRICULUM_STAFF is not an email")
    return email


def email(run: str, actor: str, staff: str) -> str:
    """The dispatcher's staff email for a run whose commands carry it (every run that spends, and a free one that writes
    rows, which keep who ran them); nothing for the others. Refuses an unknown run."""
    if run not in RUNS:
        sys.exit(f"no run called {run!r}: one of {', '.join(RUNS)}")
    named = RUNS[run]["spends"] or any(BY in c for c in RUNS[run]["commands"])
    return person(actor, staff) if named else ""


def commands(run: str, actor: str, staff: str) -> list[str]:
    """The run's commands, each as one shell line with its words quoted."""
    who = email(run, actor, staff)
    return [
        shlex.join(who if word == BY else word for word in c)
        for c in RUNS[run]["commands"]
    ]


if __name__ == "__main__":
    e = os.environ
    args = (e.get("RUN", ""), e.get("ACTOR", ""), e.get("STAFF", ""))
    if (
        "--watch" in sys.argv
    ):  # for the deploy to wait for these before it replaces the engine
        print(*watched())
    elif (
        "--email" in sys.argv
    ):  # for the workflow to mask it in the log before anything runs
        print(email(*args))
    else:
        print("\n".join(commands(*args)))
