# Handoff: nightly-green-1222b (22 Dec 2026)

Screens: SO-nightly-green

- Nightly on main after PR 1782 (run 50976126003, d726184): 4 browser tests and 2 engine tests red.
- Already fixed on main after that commit: u264:52 (a4f0e08, the Ask box follows the jobs) and u267:42 (3d2225a, visual cues).
- Fixed here: PR 1789 switched the 1:1 summary prompt (one_to_one_draft v1, 6/6) on in the seed, and its tests still
  expected it off.
  - engine test_one_to_one_draft: the seed test expects `(1, True)`; the 503 test switches the prompt off in its own
    rolled-back connection.
  - u277:45: CI has no model key, so with the prompt on the page said "The AI could not answer just now" instead of
    the fallback. The spec switches the prompt off for its run (and back on after) to prove the write-it-yourself path.
- Not fixed, noted: with the prompt on and the model unreachable, the 1:1 page shows the raw model error (model names
  and the key variable's name). Worth a plain sentence instead; left to the 1:1 thread.
- Not proven locally (local database lost in a crash); the full CI run is the proof.

## u94:73 (full run 50982743012)
ADR 0279 (ea9a3d797) hides a tab row holding a single tab (`.b-tabs[role="tablist"]:has(> .b-tab:only-child) { display: none; }`).
A skill set's panel has one tab (Levels), so u94 now expects no tab and the levels in the panel. Not a bug: the design rule changed.

## u68:204
ADR 0279 (3d2225ad9) leaves a zero stat tile off My day's summary, so a person with no notes to confirm has no `[data-stat=notes]`.
u68 waited for that tile; it now waits for the summary itself and reads a missing tile as 0.
u191:111 failed once and passed on retry in the same run (first page load); left alone.
