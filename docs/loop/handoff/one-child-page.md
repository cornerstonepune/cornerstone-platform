# Handoff: a child has one page (23 Dec 2026)

- Asked: Nimish, 23 Dec: "Pages first, test, then menu". Step 2 of the arrangement in `docs/ux/nav`; ADR 0291.
- `/growth/[id]` is the child's page. `/children/[class]/[roll]` is a route handler that only redirects (307): `tab=notes|papers|report|care` land on the same thing. Every link in the console now goes to `/growth/[id]`.
- Beside the actions, on every tab: Present %, Care and emergency, Parents and fees, The class, Edit grade and class (`growth/[id]/child-bar.tsx`, `ChildLinks`).
- Moved in: the care view (`?tab=care`, still logged only when opened), the signed-off answers under Learning › Papers, "Skills seen in class" on Overview for a child whose skills are observed (`seen-in-class.tsx`), "Against every skill".
- Titles are the child's full name on all four of the page's addresses.
- Trap: a page that calls `redirect()` under a `loading.tsx` streams a 200 first and redirects in the browser. Use a `route.ts` with `onSite()`.
- Proof: tests in ADR 0291 plus every spec that opens a child's page, green on a local copy, except u68 "for each person the counts in the menu": the folded menu hides the badge when that copy has notes waiting; nothing here touches the menu. Looked at on 1360 and 390 px as educator and coordinator, with papers, with a filled care form, and with skills seen in class.
- `docs/frontend/screens.json`: the old page's entry is marked folded, its drawing kept; `SPEC.md` is not rebuilt (`build-spec.mjs` already stops on an unknown screen "blocks" on main).
- Next: Assessments (6 of the 14 jobs nobody finished are there), then the class and staff pages. The menu waits for the educators' test.
