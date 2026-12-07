# 0145 — A parent signs in by an emailed link, reaches only their own family through `pii` doors, and a grievance is seen only by the roles named for it

Date: 2026-12-07. Status: decided by the planner, unattended (ADR 0142: build without waiting on Nimish); every item is his to reverse.
Goal: none — the goals are the seven lines of slice `parent-desk` in `scoreboard.json` (PROJECT.md M10). Brief: `docs/loop/notes/school-os.md` §4.

## Context
Until now only staff sign in (`pii.staff`, cookie `cs_staff`, `app.staff_id` sent with every query and read by every
policy). A parent has no staff row, no password, and every family table is reached only by the 'everything' group
(ADR 0143 item 7). Migrations may only add (brief rule 4): `password_link`'s purposes cannot be widened, `access_reach`'s
words cannot change. Nothing may be sent to a real parent by any session (brief rule 3).

## Decided
1. **Sign-in is an emailed one-time link** to the email `pii.parent` holds ("the site's existing email sign-in": the same
   token, hash, cookie hand-over and rate limit as "Forgot your password?", `lib/password-links.ts`). No parent password.
   The link is a new table `parent_link` (the token's sha-256, 60 minutes, used once), because `password_link` only takes
   staff purposes. The page always answers the same words, whoever's email is typed. The asks are counted in
   `password_ask`, as staff's are.
2. **A parent session is its own cookie, `cs_parent`**, signed exactly as `cs_staff` (`lib/session-cookie.ts`), naming
   the parent's email, 30 days. It opens only `/parent/...`; `cs_staff` never opens a parent page and `cs_parent` never a
   staff page. Each request finds the parent again by email (`pii.parent_by_email`): an email the school changes or
   gives to a second parent ends the session. An email shared by two parents signs in nobody (it never guesses which).
3. **The parent role is bound to one family by the parent row** (`parent.family_id`). No new database role: the site is
   still `app_web`. A parent reaches data only through `pii` functions that take the signed-in parent's id and work the
   family out from it (`parent_children`, `parent_account`, `parent_requests`, `file_parent_request`), so no argument a
   page passes can reach another family. Each child name read is logged (`parent_read_child`).
4. **A request is `pii.parent_request`** (in `pii`: a parent's words may hold names): family, the parent who sent it,
   the child (needed for an absence), kind (absence, concern, grievance), the words (at most 2,000 characters), first
   and last day for an absence, the channel (`page`, or `outside` for WhatsApp later), and the answer with who gave it
   and when. The site and the engine have no grant on the table: every read and write is a function.
5. **A parent sees what they sent**, not what the other parent of the family sent (a grievance may be about home).
6. **The office's list reads who is asking from the sign-in** (`app.staff_id`), never from an argument: the 'everything'
   reach of `staff` sees every absence and concern; a grievance only the roles in `parent_request_reader`, seeded as
   head, founder, coordinator and deputy coordinator. A grievance with no reader row is seen by nobody (fails closed).
   A special educator (in 'everything' for families, ADR 0143 item 7) sees absences and concerns, never a grievance;
   an own-class educator sees nothing. Every row shown is logged (`read_request`).
7. **One answer closes a request.** It is given once (a second answer changes nothing) and shows on the sender's page.
   No reopening tonight.
8. **The outside route** is the engine's `POST /desk/requests` (the shared `X-Engine-Key`, as `/fees/statement`): kind,
   the parent's ten-digit phone, the words, and for an absence the child's first name and the two days. It finds the
   parent by phone (`pii.parent_by_phone`) and files through the same `pii.file_parent_request` with channel `outside`.
   An unknown number files nothing (404); an absence whose child it cannot name exactly (one child of the family by that
   first name, or the family's only child) files nothing (422). Nothing calls it yet (F4).
9. **Screens**: `SO-parent-home` at `/parent`, `SO-parent-request` at `/parent/send` (one form, three kinds),
   `SO-requests` at `/setup/requests` (office only). Parent pages are phone-first, outside the staff frame's menus.

## Why
Every item is the careful reading: a parent can only ever reach their own family because the database works the family
out, not the page; a grievance fails closed; nothing new is invented for sign-in that the staff sign-in does not already
do. Each is a seeded row or one function to change.

## Not decided here
When parents are first told about the page and sent a link (Nimish; brief §6: no message to a parent); the WhatsApp desk
(F4); attachments on a request; reopening an answered request; payment through the page (ADR 0142).
