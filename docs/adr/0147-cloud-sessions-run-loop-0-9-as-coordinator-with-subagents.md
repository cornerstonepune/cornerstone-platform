# 0147: Cloud sessions run loop 0.9 as the coordinator, with the plugin's subagents

Date: 2026-12-07. Status: proposed (plan PR; Nimish merges).
Goal: none — this records how a cloud session runs the loop; loop-guard on every PR is the check.

## Context
Loop 0.9.0 is installed (`.github/loop/check_pr.py` is byte-identical to the plugin's; `.claude/settings.json` enables `loop@loop`;
ADR 0146 / PR 1070 adds `live_env` and `plan_check`). Two gaps showed in a cloud session on 7 Dec:
- CLAUDE.md section 2 still named the 0.8 roles (an Opus orchestrator). 0.9's template: a Sonnet coordinator, `loop plan` for Opus.
- The `loop` command cannot run in a cloud session: it calls `gh issue`/`gh pr` (GraphQL, refused there) and starts builders with
  `claude -p` (not signed in inside the container). `loop doctor` passes otherwise.
- The graphify hooks named `/Users/nimishshah/.local/bin/graphify`, a path that exists on the Mac only.

## Decision
1. CLAUDE.md section 2 is the 0.9 template's, plus one paragraph: in a cloud session the session is the coordinator, builds a ticket
   with a `builder` subagent following the plugin's `agents/builder.md`, reviews with `reviewer`, and proves on GitHub CI or the
   nightly run dispatched on its branch.
2. The hooks call `$HOME/.local/bin/graphify`, the same file on the Mac and in a cloud session.

## Rejected
- Rewriting the `loop` CLI to the REST API inside this repo: the CLI belongs to the loop plugin repo. Worth doing there (about 17
  `gh` porcelain calls), not here.
