# 0273 · Tell the school: the parent sorts it in two taps, and can send a voice note, photos or files

Date: 2026-12-21 · Status: accepted (Nimish, 21 Dec 2026: "I thought you'll have like a nice drop down where a parent can choose the
nature of an issue ... like a simple one or two choices so that the ticket gets auto tagged in a very simple way. And then a way for a
parent to ideally just give like a voice note or even put an attachment is important. we have so much data now on tickets and all;
where did you even use that?")
Goal: none — proved by apps/web/tests/u151-parent-request.spec.ts, packages/engine/tests/test_tell_the_school.py and a live check
Replaces: ADR 0145's three kinds on /parent/send (absence / concern / grievance) and its "The whole family" chooser.

## Decision
1. **Two taps.** /parent/send shows the school's ticket groups as tiles (Day to day, Fees and services, School life, A worry or complaint,
   Something else), then that group's ticket types as chips. The types are `ticket_type` rows (ADR 0263, from 5,446 old parent notes),
   the same ones the WhatsApp sorter uses, less `concern` (now only old forms) and `admissions` (not a parent's). The school edits them
   in Setup › Tickets; the form follows.
2. **Auto tagged.** `pii.parent_request.type_code` keeps the pick; the form's ticket takes that type, its level, owner, who sees it and
   who is told (`internal.ticket_from_request`). `kind` is worked out from it (absence, grievance, else concern), so who may read a
   request and the relay are as before.
3. **Which child** is chips with the children's first names; one child is picked already; "Both" / "All my children" means no one child
   (an absence for all files one request a child). No default of "The whole family".
4. **Voice and files.** A voice note recorded in the browser (WebM on Chrome and Android, MP4 on Safari), photos (made at most 1600 px as
   JPEG in the browser) and PDFs: up to 4, 4 MB in all, in `pii.parent_request_file` (pii: a photo or voice can show or name a child;
   never changed). Words become optional when a file is sent; the request keeps "(a voice note)" or "(a photo or file)" as its words.
5. **The school reads and answers it where it sees the ticket.** Parent questions › a form's ticket shows who it is about, the words,
   plays the voice note, shows the photos, opens the files, and has the answer box (the answer shows on the parent's Messages page and
   closes the ticket). Doors `pii.ticket_form`, `pii.ticket_form_file`, `pii.ticket_form_answer`, gated by `internal.ticket_seen`, so a
   class's educators can answer what their class sees; before this the panel pointed at a "Requests" page that did not exist.
6. **No reply time is promised** to the parent: the form says who it goes to, never by when.
7. **See as parent** shows the form disabled and says it cannot be sent from there (the office's view never acts, ADR 0172).

## Not done
- The voice note is not transcribed; staff play it.
- The relay to Chatwoot still posts the words only.
