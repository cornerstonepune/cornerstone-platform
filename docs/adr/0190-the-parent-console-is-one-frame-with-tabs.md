# 0190 — The parent console is one frame with tabs

Date: 2026-12-08
Goal: none yet — the parent console's scoreboard line is checked when the first pilot families sign in on live.
Status: ACCEPTED (Nimish, 2026-12-08: "parent console is good to go", on the five-tab drawing; "desktop and with a mobile view";
"super simple, classy, eli5")
Builds on ADR 0145/0147 (parent sign-in, parent home), ADR 0153 (one design system), ADR 0180 (parent daycare look).

## Context
The parent pages (home, pay, receipts, daycare, clubs, forms) sit in `BareFrame`: a narrow column with a logo and no way
between pages but links. Nimish wants one console a parent enjoys using, on a computer and a phone, with only the few
things parents look for: progress, timetable, announcements, messages with the school (WhatsApp and the portal as one
thread), fees.

## Decision
1. **One frame, five tabs at most**: Home, Progress, Timetable, Messages, Fees. On a computer the tabs sit in the top
   bar; on a phone the same nav is a bottom bar. The family's children are chips in the frame; the shown child is a
   `?child=` link, so every tab speaks about one child.
2. **Tabs arrive with their pages.** This ADR's ticket ships the frame with Home and Fees. Messages, Timetable and
   Progress each add their tab in their own ticket; a tab never points at a page that does not exist.
3. **Home is cards, one job each**, with an icon tile, a number or a line, and one action. No paragraph repeats a card.
4. **Words stay plain and few** (frontend-feedback rules): a page says what it is in one line; empty states name the action.
5. See-as-parent keeps working inside the frame unchanged (ADR 0172).

## Consequences
- No database change for the frame and Home. Messages reads the class desk's conversations; Timetable and Progress
  read live data; Announcements need a table: each in its own ticket and ADR.
- `BareFrame` stays for sign-in pages only.
