# Handoff: left menu, strip by default + toggle (ADR 0171 amended 10 Dec)

- Why: Nimish saw two menus (the icon strip and the 232 px labelled overlay it opened on hover, over the page). Then asked for icons when collapsed, so pages keep their width, with dynamic, smooth visibility.
- `apps/web/app/globals.css`: from 901 px a 96 px strip with names under icons; `[data-rail-box][data-expanded]` is 232 px with headings and labels; width transition on `--motion-fast`. Tab bar under 901 px.
- `apps/web/components/frame/rail.tsx`: hover timer and `data-open` removed; toggle button `[data-rail-toggle]` at the foot (aria-expanded), "[" key; writes cookie `cs_rail` (open/folded). `RAIL_COOKIE` lives in `lib/menu.ts` (a client module's export is a reference on the server). `components/app-frame.tsx` reads it for the first paint.
- `apps/web/tests/u171-rail.spec.ts` tests 1 and 3 pin it (strip by default, hover opens nothing, toggle widens, kept on the next page, "[" folds). `goals/uxn3-the-menu.yaml` follows test 1's title.
- Not verified locally (no DB in this session): CI runs the suites; live screenshots at 1440 folded/expanded and 390 after deploy.

## Follow-up 10 Dec: the fold toggle stays in view
On a short window (745 px tall) the foot's toggle sat below the rail's scroll. The nav no longer scrolls as a whole: `.rail-body` scrolls, the head and foot stay. Live-checked before the fix only.
- 10 Dec follow-up (PR 1472): in the strip, Help stacks its name under its icon like the other lines.

## 10 Dec evening: each place in one spot
- lib/menu.ts: sections `care` and `receipts` removed (Fees' tabs). Fees `opens: ["care","receipts"]` keeps the line for a person holding only those rights. Fees matches every /fees/* page.
- Tests updated (plan/ branch): tests/menu.ts list, u13 + u62 section label lists, u171 test 3 (lit line on /fees/care and /fees/receipts is Fees), u174 test 5.
- globals.css: `.rail-body` fades at the bottom (mask on `--space-4`), no scrollbar.
- Done: the Fees tab is "Fee list"; "Families" is only /setup/families.
- Fees tab "Families" renamed "Fee list" (coordinator OK, 10 Dec), so one name is one page.
- lib/page-rights.ts OWN maps /fees/care -> care and /fees/receipts -> receipts (rights no longer come from a menu line; u198 test 1).
