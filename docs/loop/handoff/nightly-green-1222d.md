# Handoff: nightly-green-1222d (22 Dec 2026)

Screens: SO-nightly-green

Follow-up to PR 1807 (merged f9ebca0), on the two things it left unverified.

- My day's clash card ("Two lessons at once, not accepted"): the timetable's Conflicts tab lists one class's clashes, and with no class
  named the page opens the first class with lessons (timetable/page.tsx `classId`), so the card's link could open a class with no clash.
  The card now names the fortnight and a class of the first clash not accepted (`firstOpenClash` in lib/timetable-ui.ts, read only when
  the school's count shows a clash; same order as the engine's count, today_school `_clashes`, from today on). u65's grid test checks the
  link carries that class and fortnight whenever a clash card shows.
- Data register and consent: no change needed. `consent_now.register_unchanged` compares each consent's fingerprint of the register
  with today's, and a sent report and a parent's view of signed notes need it true, so any change to the register's words does ask for
  consent again, by design. On live (read 22 Dec 13:15 UTC): 0 consents on record, and the register is the 10 Nov load (9 entries;
  no `fees` entry at all), so editing the seed's `fees` words touched no parent. Open (not ours): live's register is six weeks behind
  the seed; loading it is a step for whoever owns consent, and it must happen before the first consent is recorded, not after.
