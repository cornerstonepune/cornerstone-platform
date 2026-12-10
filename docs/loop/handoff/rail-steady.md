# Handoff: one steady left menu (ADR 0171 amended 10 Dec)

- Why: Nimish saw two menus, the 72/96 px icon strip and the 232 px labelled overlay it opened on hover, drawn over the page.
- `apps/web/app/globals.css`: the rail is 232 px with names from 1100 px; a 96 px strip with names under icons from 901 to 1099 px; tab bar under 901 px. No open state.
- `apps/web/components/frame/rail.tsx`: hover timer, `data-open`, pointer handlers removed.
- `apps/web/tests/u171-rail.spec.ts` tests 1 and 3 pin the new behaviour (names visible at 1440 with no hover; at 1000 the strip opens nothing on hover or focus). `goals/uxn3-the-menu.yaml` follows test 1's new title.
- Not verified locally (no node_modules/DB in this session): CI runs the suites; live check with screenshots at 1440 and 390 after deploy.
