# 0173 — Staff check-in is one tap, accepted on the school's connection or on campus

Date: 2026-12-08
Status: PROPOSED (drawn by the "gate check-in and staff attendance" thread, 8 Dec. Nimish approves with
`loop approve SO-staff-in` and answers the open questions below).
Goal: none — the sentences proposed for `scoreboard.json` are in "Sentences" below; each goes in when Nimish agrees it.

## Context
Today the guard scans a QR for each educator. Nimish, 8 Dec: "the moment they login to wifi of the school, their
attendance is logged in - just need a fail safe for days when the wifi is not on".

Checked 8 Dec 2026:
- A web page cannot read the name of the Wi-Fi network a phone is on, and it cannot run in the background. The
  platform is a website, so it cannot log anyone in without them opening it.
- The school's Wi-Fi equipment can see a phone join. An iPhone keeps one fixed private Wi-Fi address on a
  password-protected network by default, and changes it every two weeks only on open or weakly secured networks
  (support.apple.com/102509). Android also gives each network its own address, and it is usually kept (worth
  verifying on the school's phones). Whether the equipment can tell the platform depends on its make.

## Decision
1. **One tap, "I'm in", on the educator's My day page.** The engine accepts it when it comes from one of the school's
   own internet addresses (a setting). That is "on school Wi-Fi" as far as a website can tell.
2. **The fail-safe is the phone's location.** When the address is not the school's (Wi-Fi off, or the phone on mobile
   data), the page asks for the phone's location once. The engine accepts it within the campus circle (a setting:
   centre and radius, drawn as 150 m) when the phone reports an accuracy of 100 m or better. Only "on campus, yes or
   no" is kept, never the coordinates.
3. **Otherwise it is refused, kindly:** "We can't tell you're at school. Ask the office to mark you in." The office
   marks the educator in with a reason. Who marked, when and why are kept.
4. **"I'm leaving" works the same way.** A day with no "leaving" shows "no out time". It is never guessed.
5. **Each check-in records how it was accepted:** school Wi-Fi, location, office or Wi-Fi equipment. Append-only:
   a correction is a new row.
6. **The office and the coordinator see the day** on `/people/staff-in`: who is in, late after the start time (a
   setting), not in, and on approved leave (ADR 0167). Late is shown in amber on the time, never in red on the
   person.
7. **Truly automatic later, if the equipment allows.** Each phone is paired once: its first accepted tap on school
   Wi-Fi is matched to the phone the equipment saw. After that, a join logs "in" with no tap. This is a later slice and
   waits for the answer to question 1.

## Open questions
1. What Wi-Fi equipment does the school have (make and model, and whether it has a controller or cloud dashboard)?
   That decides whether item 7 is possible. Nimish, 8 Dec: later. Items 1 to 6 go ahead without it.
2. Does the school's internet have a fixed address? Most home and small-office broadband in India changes it unless a
   fixed address is bought (not verified for the school's provider). If it changes, item 1 falls to item 2 every
   time the address moves, until the setting is updated.
3. The start time, and the minutes of grace before "late". Drawn: 8:00, with 10 minutes of grace.
4. Does support staff (guard, helpers, drivers) check in this way, or only educators?

## Sentences (proposed for scoreboard.json, slice `the-day`)
- An educator on school Wi-Fi checks in with one tap, and the time is kept.
- When the Wi-Fi is off, a check-in on campus is accepted by the phone's location, and one away from school is refused.
- The office sees who is in, who is late and who is not in, the same morning.
