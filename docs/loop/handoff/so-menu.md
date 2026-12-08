# Handoff: SO-menu (left rail, grouped by job)

Date: 2026-12-08. Spec: ADR 0171 + `design/wireframes/SO-menu.html`. Branch `claude/project-thread-yjcu1d`, local only.

## Done
- `lib/menu.ts`: SECTIONS are the flat lines, each with a `group`; `GROUPS`, `groupLabel` (Staff reads Me for a non-coordinator); `sectionsFor({ keepsStore, teaches, office })`. Lines on this branch: My day, Parent tickets, Timetable, Children, Assessments, Curriculum, Fees, Daycare and clubs, Families, Claims (key `money`), Stock; Setup is the rail foot.
- `components/frame/rail.tsx` (was top-nav.tsx): `MenuRail` (`nav[data-rail]`, logo head, groups, foot School setup for the coordinator + Help) and `TabBar` (four lines + More sheet when more than five lines). Widths and the icons-only hover/focus behaviour are CSS in `app/globals.css` (`[data-rail-box]`).
- `app-frame.tsx`: rail | (bar + main); `teaches`/`office`/`keepsStore` read server-side. MoneyLink and StockLink removed from the person menu. BrandMark gained `rail` size; under 901 px the logo stays in the bar.
- Guide page `money.json` renamed `claims.json` (test_guide reads the menu label).
- Tests moved to the rail (see commits).

## Next
- PRs for Register (/children/register), Receipts (/fees/receipts), Leave (/staff/leave) add their line in `lib/menu.ts` (Register: group today, and Office for an office person who does not teach: `sectionsFor` does not do that yet, nothing to move until the page exists).
- Open: does Karthik have a staff login (ADR 0171).

## Blocked
- Nothing.

## Unverified / known
- Pre-existing failures on the base commit: u13-route-walk (`/parent`, `/parent/send` outside the menu; and the 3-click walk), u51-ux-rules (empty-column on assessment paper), test_guide button test ("Reading correct").
- u99 "school list" fails on one local scratch DB only (passes on another, and on a base DB with this code): data state, not the menu.
- Dark mode, 701-900 px header and real phone devices not looked at.
