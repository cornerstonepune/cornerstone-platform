# Handoff: SO-menu (left rail, grouped by job)

Date: 2026-12-08. ADR 0171. Thread "Redesign the console menu".

## Done
- PR 1208 (merged 04:47 UTC): left rail grouped by job, open from 1280 px; live by 05:40 UTC.
- PR 1213: the rail is a 72 px icon strip at every laptop width, opening over the page 120 ms after the pointer rests
  on it, or on keyboard focus (Nimish 05:46 UTC). Receipts line under Office. Fixes the Check page table overflow (u137).

## Next
- Register (Today) and Leave (Staff) lines when their pages land (1178, 1179); tests/menu.ts lists change on a plan/ branch.
- Pin button to keep the rail open: not built, not asked for by Nimish.

## Blocked
- Nothing. Open: does the office (Karthik) have a staff login (ADR 0171 Open).
