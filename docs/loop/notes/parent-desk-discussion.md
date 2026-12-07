# Parent desk: the discussion so far (7 Dec 2026). NOT agreed. Nothing is built until Nimish agrees.

## What Nimish said (7 Dec, morning)
- Discuss before developing. He wants the whole package on the WhatsApp tool: menu, flows, templates, campaigns.
- Today in Creo a parent's complaint or grievance is seen by the child's educator, the coordinator, the principal "and the rest". That is the play. (This contradicts scoreboard line "A grievance is seen only by the roles named for it, never by an educator": ask him about a grievance that is about the educator.)
- He asked: does a parent's message become a ticket that staff reply to, with the reply going out on WhatsApp? Or do staff work in a screen of WhatsApp chats? It must be easy to manage many parents at once, with issue types.
- A 24-hour reply window is fine as the target. He asked what happens when the school replies after 24 hours, since these are conversations.
- Admissions did not use chat flows for collecting details: the chat sends a link that opens a small web form in the browser, pre-filled. He wants the same idea: the easiest way in for a parent, and a manageable way for the school to handle issues at scale.
- Use a default bank statement layout for the fee tally (he has no statement to give).
- The scoreboard is too coarse for him: he expected each slice as a milestone with sub-milestones (back end, front end, live), not 15 to 22 flat lines.

## What the WhatsApp tool already does (read 7 Dec, code and docs only, nothing run)
Repository `cornerstonepune/cornerstone-admissions` (fork of wacrm, Meta Cloud API direct).
- Configure only: first-message and keyword menus with reply buttons (3) and lists (10); a visual flow builder (ask, check, tag, assign, call an outside URL); templates (create, submit to Meta, status; variables, buttons, document header); campaigns to tags, a custom field or a CSV with per-parent status (screen hidden in the admissions copy); inbox with assignment and open/pending/closed; an API to create a contact and send text, template or media; an outgoing call on every message received.
- Missing: forms inside WhatsApp; any idea of family, child or class; a ticket record; teams; send-later campaigns (no code found that sends them); interactive messages through the API; Hindi or Marathi screens.
- A parent number on the admissions deployment would make every parent message an admissions lead: the parent desk needs its own deployment and database (already decided, ADR 0141 item 6).
- The admissions pattern he means: the flow sends a link with the phone and child's name filled in (`src/lib/flows/templates.ts`, `{{vars.child_name|url}}`).

## Proposal (coordinator's, for him to change)
1. WhatsApp is the door, the platform is the record. Staff do not work in a chat screen.
2. Parent side: the parent messages the school's number and gets a menu (absence, concern or grievance, fees, something else). A tap sends a link to a small page on the platform, already knowing who they are from their number, with their children as tick boxes. The link sent to their own WhatsApp is also how a parent signs in to their page (replaces email sign-in in school-os.md section 4).
3. School side: every submission is a ticket in the platform: type, child, class, owner, status (new, in progress, waiting for parent, closed), reply-by time. Seen by the child's educator, the coordinator and the principal, as in Creo. An absence shows on the educator's day and closes itself.
4. Replying: staff type the reply on the ticket. Inside 24 hours of the parent's last message it goes out as a normal WhatsApp message. After 24 hours the system sends an approved template ("Cornerstone has replied about <child>: tap to read") whose button opens the ticket on the parent's page; the parent's tap or reply reopens the window. The parent's WhatsApp replies come back onto the same ticket.
5. The WhatsApp tool copy holds only: the number, the menu, the templates, the campaigns (groups by campus, grade, class, daycare from the children file) and its inbox as a fallback for free text, which becomes an "other" ticket.
6. Reuse check not done: an open-source help desk with a WhatsApp inbox (Chatwoot was the candidate) was not looked at. It would not know class or family, which is what decides who sees a ticket.

## Still open with him
Who answers (one office person or the class educator); who sees a grievance about an educator; reply-by times; who may send to the whole school and to a class; whether parents' numbers may be loaded into the new copy's database; creating the new database, deployment and Meta test number (his approval).

## Decided by Nimish, 7 Dec (later the same morning). Turn these into an ADR with the next free number.
1. A parent's ticket, a grievance included, is seen by the child's educator, the coordinator and the principal, and any of them can answer it. This replaces the scoreboard sentence "A grievance is seen only by the roles named for it, never by an educator": change that line.
2. The system must not be tight. Topics go beyond absence, concern and grievance: admissions, travel and transport, events and others. A ticket can be assigned and reassigned to a person.
3. Do NOT build a ticketing system. Use an open-source one. The reuse check comes first (five minutes, his rule: maintained in the last 6 months, permissive licence, widely used; say what was picked over what and why). Candidates to check, none verified: Chatwoot, Zammad, FreeScout. The question to settle: can it take WhatsApp through the existing tool or Meta directly, assign tickets, and limit who sees a ticket by class and section, which only the platform knows.
4. Who may send a message follows access: an educator to their own class; a coordinator to their sections (today all sections); whole school only for those with whole-school access.
5. Load the real data and the parents' numbers now, on LIVE. Everything is built at console.cornerstoneschool.in with its own menu entries. Nothing is to be left only on this Mac. No fake data for trying things: test on the live data. The portal is hardly used right now, so this is the time.
   - What this changes in ADR 0142: item 8 (real data only on this Mac) is reversed; he has given the go for the live load.
   - What stays, the coordinator's call, his to reverse: the repository is public and CI has no personal data, so the automated tests in git keep made-up people; the scoreboard's live checks and every hands-on check run on the real live data. Nothing is sent to a real parent until he says so.
   - BLOCKED on one thing only he can do: this Mac has no connection to the live database. He puts the live connection string (Supabase dashboard, Database settings) in `/Users/nimishshah/cornerstone/private/live.env` as `LIVE_DATABASE_URL=...`. Never in chat, never in git. Then: `engine family import` dry run and real run against it, counts only; raise the 2027-28 charges once the fee tickets are in.
