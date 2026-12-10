# B5 finish from the live probe (10 Dec, ~16:00 UTC)

Live, before (Chrome 1440x671; 500x667 is Chrome's narrowest):
- /money/rules 10: 2 oversized boxes ("Who approves" one tall column of short sentences 8% ink; ops-lead ladder full width 6%), length 2.9.
- /money/new 11: 1.8 screens with no heading (one long form column).
- /fees at 500 wide 11: 7.1 screens (20 phone cards of 193 px).
- PR 1487 widened Next due + actions by 24 px: on a 1302 px container that cuts the families table off sideways.

Fixes:
- Rules: kinds of claim side by side (auto-fit 20rem columns); ladder box only as wide as the roles. Live with injected CSS: 11 (length only at a 671 px window).
- New claim: two columns from 701 px (bill, note row, submit span both). Live with injected CSS: 12.
- Fees on a phone: kit `[data-phone-cap]` shows the first 8 cards under 768 px, with its own "8 of N shown ... show all" line.
- Fees columns: Family 9.75rem, Children 6.5rem (first names), Grade 6rem: table 1302 in 1302.
Local sweep after: /fees, By grade, /money/new 12/12 at 1440 and 390.
