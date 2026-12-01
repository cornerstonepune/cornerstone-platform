# Handoff: editing a paper before print (items 3, 4, 6 of the feedback of 1 Dec 2026)
**Branch:** plan/paper-edit-many, cut from main f729d3f13. Plan only: wireframes S21, S22, ADR 0131, ticket bodies. No product code, no seeds, no tests, no issues opened.
**Waits for:** (a) Nimish's approval of both wireframes; (b) #967 merged (it changes `edit_paper.py`); only then open the issues and cut seeds. Nothing here merges before (a).

## What was found in the code (main f729d3f13)
1. The approval covers only the bytes of `design/wireframes/S21-*.html` and `S22-*.html`. Today these are frames around `docs/frontend/wireframes/{assessment,paper}.html`, so a change drawn only there would not void the approval. The change must be drawn in the S21 and S22 files themselves.
2. `_edit(ids, removed, added, at)` already makes one new code and one history row for any number of questions. `remove` passes one id. Route `POST /paper/{qr}/remove` takes one `item_id`.
3. **Trap for item 6.** The website names a class practice or assessment by `setKeySql` (apps/web/lib/queries-papers.ts): 'areas:' plus the copy's `key.areas`. `_edit` writes new areas from the questions left (`covers`), so on a class paper an edit that empties a skill and level, adds a new one, or joins two lines alike, moves that copy to a DIFFERENT assessment and its page answers 404 after the click. Home assessments are safe (their set is null). An edited copy must keep the areas it was made with as its assessment's identity; the wording printed on the page can still come from what it now holds.
4. **"One paper for all" is stored nowhere** (`way` is dropped in maker.make). Proposed without a schema change: copies are one paper for all when, walked back through `replaced_by` to the first copy, they held the same questions in the same order, with the same kind, class and week; one copy a child, the newest not void. Children drawn their own never share a list (`taken`).
5. One request is one transaction (`api/deps.py`), so all-or-none across copies is the natural shape. A page rendered for a refused change is a file no row names. Rendering is the slow part: reuse one Playwright (`pw`, as maker.make does), lock rows in id order. `engineSend` gives up after ENGINE_WAIT_MS: the answer may be late though the change was kept, so the screen must read the state again and never say "nothing changed" on a timeout.
6. **Permission.** `changeThisPaper` and `approveThisPaper` ask `home_papers` for every kind. Use `class_papers` for practice and assessment, `home_papers` for focus (and custom, unchanged), from the copy's own `sheet_instance.kind` in the database, never from the form; then `mustSee` for every code named, which is the one that limits a person to their classes. `approveThisPack` and `changeLevel` already use `class_papers`. Both rows name `educator` and `mayUse` is true for everyone today, so nobody gains or loses anything.
7. The paper list has no "drawn for this child" fact: a class copy from a library worksheet or the older generated pack has another template source and the engine refuses it. Edit is offered only where `source = 'focus'` and there is a child; others keep "Change the level before print" / the reason.
8. "Approve this home assessment" must name the kind.
9. **Unrelated defect, not fixed here, its own ticket:** `pack.approve` (whole class pack) never records the questions as given (`shelf.seen_by`); only `edit_paper.approve` does. A class paper made to wait and approved with its pack is later offered the same questions as new.

## Decided (ADR 0131 says these in full)
- Item 4's rule "ask each time, all who can take it ticked, skip printed" was the recommendation put to Nimish, taken as accepted by their words "You have my go for everything, so just go ahead and start doing stuff, whatever is required."
- The change applied is read from the edit's own history row by the engine, never sent by the browser. Each copy gets its own code and its own history row, naming the edit it follows.
- All or none. If a ticked copy can no longer take it (printed, given, uploaded, edited since, limit, question gone or already there) nothing is written to any of the others, and the question is asked again with that child listed and why. The first child's own edit stands: it was its own click before the question was asked.
- A child recently given an added question is still ticked and the days are said beside them: the same rule as one copy today (offered with its days, may be chosen).
- An approved copy changed goes back to waiting for approval; the question says how many before the click, and the answer says so after. One change to several copies is not one approval of several: each copy is approved by itself as today.
- A copy whose paper is replaced, printed, given or uploaded is never ticked and cannot be. "Not now" changes nobody.

## Session 2 (1 Dec, Plan): stopped at the context budget, part done
- **Done:** S21 and S22 drawn in the S21/S22 files themselves (9 and 18 states, each at 1280 and 390; the built frame kept below).
  Generated by a script; edit the HTML directly from now on. Not yet done: the 390 check fails (page scrollWidth 420 on S21,
  497 on S22; no element outside the `.scroll` boxes overflowed, so look at `.scroll`/`.frame.phone` and the long h1/toc).
- **Left:** fix the 390 overflow, re-shoot and look; ADR `0131` (free on every branch and open PR; 0130 not found anywhere
  pushed); tickets T1–T7 under `docs/loop/tickets/paper-edit-many/`; open the ONE PR. Do not merge.
- **Decided while drawing:** the single per-row Remove goes (one way to remove; the bar says the cost before the click,
  the old button needed a second step). Existing u76 test clicks "Remove": its plan seed must change it. An added
  question is placed on another copy after the question it followed on the first copy; without that question, at the
  same number; past the end, at the end. A timeout says "may still be made, read again"; never "nothing changed".
- **Corrections to the facts above:** (6) `approveThisPack` picks home_papers for focus, class_papers otherwise.
  (4) maker's ways are `same` (one paper for all), `each`, `own`; `each` and `own` share `taken`. Limits seeded: fewest 1,
  most 40, `exposure.days` 21. `_edit`'s "most" refusal counts the old paper (`len(p['item_ids'])`), not the new: fix in T1.
  `design/tokens.css` does not exist (README says `../tokens.css`): the drawings link it and also
  `apps/web/design-system/tokens.css`, whose names were checked.

## Session 3 (1 Dec, Plan): wireframes only, stopped at context budget
- **Done:** 390 check passes (scrollWidth 390 on both; cause was the long page title). Repeats folded to "⋯ as in state N",
  phone frames show only what differs (state 17 / S21 state 8 stay whole), contents list split "look at these first"
  (S21: 1, 4, 5; S22: 2, 3, 6, 10, 11, 12) / "the other states". Heights at 1280: S21 12,052, S22 30,357 (from 18,309 / 62,657).
  Static checks clean (no hex/rgb, all var names in apps/web/design-system/tokens.css, labels on every control).
- **Seen in pieces, not yet fixed (S22):** Subtract · Hard group still "3 questions" after Q7–9 removed (states 6, 9–13);
  "4 skills and levels" should be 3 where 12 questions remain; state 15 header 15 vs rows 12; state 16 "0 questions · 4 skills";
  state 18 key list touches the bar (add margin); "Show them" button needs a gap; state 10 Gus Goat note runs together;
  built iframe renders blank in headless file:// (link works). S21 (all 17 pieces looked at): state 8 says phone buttons are
  full width but "Approve this pack"/"Edit this paper" are not (add .actions or width rule in the phone frame). S22 all pieces looked at, also to fix:
  state 9 Alba/Eli unticked but Note says "will wait again"; state 6 "waits for approval again" for a copy never approved;
  state 7 drops Bea Badger (4 vs 5 others) unexplained; state 10 Medium group still 6 after an Add (16 held);
  split columns squeeze names (2fr/3fr: try table above panel); phone Approve/Show them not full width or 44 tall;
  state 11 phone "was approved" runs on; state 10 CODE-C9 splits. Laptop frames clipped at right in shots = scroll box, fine.
- **Next (wireframes):** done per the coordinator on 1 Dec; another reviewer is looking at them. Not touched in session 4.

## Session 4 (1 Dec, Plan): ADR, tickets, PR
- **Done:** ADR 0131 (0131 free on every branch and open PR; 0130 is PR #969's). Tickets T1–T7 in
  `docs/loop/tickets/paper-edit-many/`. Diff grep: no emails, no CS-style codes, no ids, no "teacher". PR #971 open, NOT merged.
- **Verified in code:** every fact 1–9 above. Nuance: `maker.make` locks `child` rows in id order (`maker.py:120`), not papers.
- **Next:** Nimish approves S21 and S22; #967 merges; then open T1–T7 as issues and cut seeds (order T1→T3→T2, T4→T6→T5, T7 any).
