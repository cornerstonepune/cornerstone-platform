# One set of visual cues: My jobs, an event, 1:1s (sample)
**State:** draft PR 1788, 22 Dec 2026. A sample for Nimish's look; not for merge until he says so.
**Why:** Nimish, 22 Dec 2026: the newest screens have "barely any colors or barely any tags"; a school app should be "full of visual cues, icons, tabs, colors, rightly used".
**Built:** `apps/web/components/cue.tsx` and the `b-cue…` block at the end of `components/blocks.css`. Tile colour = part of school life; tile drawing = the exact thing; red, amber, green = urgency only, with a word; button colour = what a press does.
**Checked:** types, lint, `docs/ux/probe.js` at 1440 and 390, and by hand on a local story school: add a task, put a learning on the plan, mark a job done, filter by kind.
**Left after his yes:** ADR and the rule in `docs/frontend/DESIGN.md` §0, specs that pin the old markup (u260, u262, u263, u274, u277), every other screen and role.
**Known:** the probe asks every page for a purpose line; an event and one 1:1 now say it with chips instead. Choosing many tasks at once is on a laptop only.
**Blocked:** waits for Nimish's answer on the look.
