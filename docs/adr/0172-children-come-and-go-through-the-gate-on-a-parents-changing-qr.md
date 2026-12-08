# 0172 — Children come and go through the gate on a parent's changing QR

Date: 2026-12-08
Status: PROPOSED (drawn by the "gate check-in and staff attendance" thread at Nimish's request, 8 Dec. Nimish approves
with `loop approve SO-gate` and answers the open questions below).
Goal: none — the sentences proposed for `scoreboard.json` are in "Sentences" below.

## Context
Creo, used today, gives each parent a QR code. The guard scans it at drop-off and logs that the child came in. Nimish,
8 Dec: "gate check in is required for younger kids for sure when the parents drop off"; the guard "cant remember the
name of every child"; "we need something to manage when there are say 20 kids getting down from the bus".

What the platform has: a parent belongs to a family, and the family holds the children (`parent.family_id`,
`family_child`, ADR 0143). A parent signs in from a WhatsApp one-time link and stays signed in for 30 days
(`SESSION_DAYS`, ADR 0145/0147). The morning register (ADR 0166) is the day's attendance. There is no child photo, no
list of who may collect a child, and no gate role.

Checked 8 Dec 2026: the browser's built-in QR reader (`BarcodeDetector`) works in Chrome on Android and is switched off
by default in Safari on iPhone (caniuse.com/mdn-api_barcodedetector). So the scanner page needs a small JavaScript QR
library as a fallback. Which library is chosen at build time, and its name is checked against its current docs then.

## Decision
1. **A gate pass belongs to one adult, never to a child.** Each parent, and each other adult the parent names as a
   collector, has their own pass. One scan shows every child of the family whom that adult may bring or collect, so
   siblings take one scan.
2. **The pass on a phone changes every 30 seconds.** It sits on the parent's home page as a code made from the pass's
   secret and the current 30-second window. The engine accepts the current window and the one before it. A
   screenshot forwarded to someone else stops working within a minute. The code is not a stored image and is never
   sent on WhatsApp: the page draws it from the pass, so there is nothing to forward and nothing to lose.
2a. **Getting to the pass in two seconds at the gate.** The parent signs in once from the WhatsApp link. The parent
   page then stays signed in, and from now on each visit renews the 30 days, so a parent who uses the gate is never
   signed out. Today the 30 days count from sign-in. The site gets a web app manifest, so "Add to Home Screen"
   puts a Cornerstone icon on the phone that opens straight on the pass. If a parent is signed out at the gate anyway,
   any message to the school's WhatsApp number brings a new link back within seconds, once sending is on. The
   printed card still covers drop-off, and at pickup the guard finds the child and calls the office.
3. **A printed card is for drop-off only.** One fixed code per family, printed by the office. It logs a drop-off and
   is refused at pickup. Reprinting a card makes a new code, and the old card stops working.
4. **The guard has a gate role** (`role_code` `gate`) and a page `/gate` on a school-owned Android phone. That phone
   signs in the way staff sign in. The page shows only the camera, the result of a scan, and today's list. It never
   shows fees, notes, tickets or phone numbers.
5. **Drop-off:** a scan shows the children with photo, first name and class, all ticked. The guard unticks any child
   who is not there and taps "In". One tap writes one gate event per child: the child, `in`, the time, the adult whose
   pass it was (or "family card"), and the guard.
6. **Pickup (separable; drawn so Nimish can cut it):** a scan shows the adult's photo in large and "Can collect", with
   the children the adult may take. The guard ticks who leaves and taps "Out". An adult who is not on the list, a card,
   or an expired code gets a refusal screen: "Do not hand over. Call the office." The office can let a child go with a
   reason. The reason, the office person and the time are kept.
7. **Collectors are named by a parent** on the parent's page: name, relation (driver, grandparent, nanny), phone
   number, photo, and optionally a last day (for example, "today only"). A collector reaches only their own pass, by a
   WhatsApp link sent to their number. Sending to anyone waits for Nimish's go, as every send does.
8. **Photos (Nimish, 8 Dec, card: "Yes, photos held privately").** A parent adds a photo of each child and each
   collector, and the office can replace one. Photos are kept as ADR 0169 keeps payment screenshots: on the engine's
   disk by an id, never in git, a log, a prompt or a URL that works without sign-in. They are shown only on the gate
   page during a scan and to the child's class educators. A photo goes when its child leaves or its collector is
   removed.
9. **The gate does not take the register.** The register page (ADR 0166) shows "came in 8:12 with Mother" beside the
   child, and the class educator still marks the child. A child scanned in but not in class is exactly the case the
   register must catch.
10. **Bus children skip the gate.** The bus attendant ticks a boarding list on a phone. That list is a later slice. It
    is drawn here only to show where it fits.
11. **The office sees the day** on `/children/gate`: who came in and when, who left and with whom, who is still in
    school after the end of the day, and every refusal and office release.
12. **Data:** one append-only table of gate events (a correction is a new row), one of passes (adult, secret, card
    code, ended at), and one of collectors in `pii` (names, phones and photo ids live only in `pii`). The migration and
    hidden tests follow once Nimish approves the drawing and answers items 1 to 3 below.

## Not in this decision
- Families with children in different classes: a WhatsApp chat today goes to the office unlabelled (ADR 0147 item 10).
  A "Which child is this about?" button reply is proposed separately.

## Open questions
1. ~~Which classes use the gate?~~ Nimish, 8 Dec: every class ("keep it relevant for all students"). Every child
   who comes or goes with an adult passes the gate; bus children go by the bus list (item 10).
2. Pickup now, or drop-off first? Drawn as a separate part. Recommended: both, because pickup is where the safety is.
3. Does the gate need to work when the school's internet is down? Drawn: no. The guard writes the paper log, and the
   office enters it later as office events. Working offline would mean keeping family photos on the guard's phone.
4. How long is the gate log kept? Proposed: the school year plus one year.
5. One guard phone or two at peak? Each scan takes about three seconds (a guess, to be measured).

## Sentences (proposed for scoreboard.json, slice `the-day`)
- A parent shows a changing QR on their phone at the gate, and one scan logs every child they drop off, with the time.
- A forwarded screenshot of the QR is refused after a minute.
- At pickup, the guard sees the photo of the adult, and an adult who is not on the family's list is refused.
- The office sees, the same day, who came in, who left with whom, and who is still in school.
