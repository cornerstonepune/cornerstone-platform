# Handoff: retire the blocks gallery (ADR 0213)

Nimish (10 Dec): the new kit is the one design system; remove what it replaces. The coordinator asked B6 to retire /setup/blocks.

## Done
- Deleted the gallery (app/(app)/setup/blocks: page, legend, samples, grid and peek samples), lib/blocks.ts, the gallery CSS in components/blocks.css, the "blocks" feature in lib/access.ts and both links to it (Setup's area table, Curriculum skills).
- /setup/blocks now redirects to /setup (next.config.ts), so an old bookmark still lands somewhere. The kit's reference is design/wireframes/DS-kit.html.
- docs/frontend/screens.json drops the `blocks` screen; built.json and help.json are regenerated (scripts/tokens.mjs, scripts/help.mjs).
- Two tests read samples from the gallery, so they are rewritten (plan branch):
  - u161: ChatThread and the desk's chips are rendered from the kit to markup and set as the page. Same assertions as before.
  - u84 A4: the filter row is checked on /children/assessments?status=check. The only change: More filters holds "at least one" dropdown instead of exactly one.

## Not verified
- Playwright u161, u84 and u12/u13 (help and route walk follow screens.json) run in CI only. A local render of the u161 sample shows the same kinds, words and chips.
