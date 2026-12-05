# HANDOFF

_Overwritten at the end of every session. Keep under 30 lines. Facts only._

**Updated:** 2026-12-05 (night) · **By:** coordinator (Opus 5.5) · **Branch:** plan/approve-s22 (from main eca0c9ba6, worktree `.loop/approve-s22`)
**Note:** the coordinator's fuller handoff (G1–G4 work, 92% release check) is on the local branch plan/science-resources (unpushed, licensing detail: never push it).

## S22 Check page redesign: drawing merged, approval NOT yet valid
- Nimish (5 Dec): the Check page has no structure; paper details belong on top; photo controls are three rows of buttons; a gap above the table; the Why column is mostly empty.
- PR 1002 merged (eca0c9ba6): S22 states R1–R5 in four labelled sections, no Why column (reason under Result), ADR 0138 (proposed). Made-up paper data because the repo is public.
- Nimish ran `loop approve S22-check-answers` in the main folder, which is on plan/science-resources and holds the old 879-byte S22 stub. So the approval hashed the stub and is wrong. That folder still has the uncommitted change to design/approved.json.
- Later: Nimish re-ran it in `.loop/approve-s22`; `loop status` there shows S22 APPROVED 2026-12-05. The design/approved.json change is UNCOMMITTED in that worktree: carry it in the next plan PR.

## Next step
1. The approval is done. Check the main folder no longer has the wrong approved.json change (Nimish's `git checkout design/approved.json` there).
2. `loop plan "Ticket and seed the S22 Check page layout from ADR 0138 / states R1–R5"`, carrying the approval commit in that plan PR. Then build, review, merge, release, and a live check on a G3 W44 paper.
- Open from #999: the Result column keeps empty space on wide screens (kept for reason lines). Narrow it if Nimish asks.

## Don't repeat
- Tell Nimish which folder to run `loop approve` in: the approval hashes the file in the current checkout.
- A plan brief containing the words "loop approve" is refused by the hook (false positive). Leave them out of briefs.
- Hooks refuse any command naming design/approved.json, even a read. Use `loop status`.
