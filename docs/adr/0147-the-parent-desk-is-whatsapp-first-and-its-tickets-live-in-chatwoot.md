# 0147 — The parent desk is WhatsApp first, and its tickets live in Chatwoot

Date: 2026-12-07. Status: decided by Nimish in the project thread "Build the WhatsApp parent desk" (cards and messages,
7 Dec morning) and in `docs/loop/notes/parent-desk-discussion.md` (branch `plan/handoff`, "Decided by Nimish, 7 Dec").
Goal: none — the goals are the seven lines of slice `parent-desk` in `scoreboard.json` (PROJECT.md M10), four of them rewritten here.
Supersedes ADR 0145 items 1, 6 and 7 and the scoreboard sentence "A grievance is seen only by the roles named for it,
never by an educator". ADR 0145 items 2, 3, 4, 5 and 8 stay. Brief: `docs/loop/notes/school-os.md` §4–5.

## Context
ADR 0145 (planned unattended, merged as PR 1068) built a web page with email sign-in and the platform's own request
list. Nimish's decisions the same morning reverse three of its rules: WhatsApp is the parents' main channel, the school
does not build its own ticketing, and a ticket is seen by the child's educator too. PR 1068's migration is add-only and
nothing uses it yet, so it stays and is reconciled in the slice, not reverted (Nimish, 7 Dec).

## Decided
1. **WhatsApp first.** A parent's main way to reach the school is the school's WhatsApp number. The parent's page
   (fees, children, raise a ticket) is the second surface, opened from WhatsApp.
2. **Sign-in is a one-time link sent in WhatsApp**, tied to the parent's phone (`pii.parent_by_phone`), swapped on
   opening for the `cs_parent` cookie (ADR 0145 item 2). Pattern: Jhaveri Instinct's "Open menu" link
   (single use, 10 minutes, only hashes stored). The emailed link (ADR 0145 item 1) is not built now; email is
   captured later, only for parents who need it. Seed `plan/t1063` (email sign-in) is retired.
3. **No WhatsApp Flows.** Forms are small platform pages opened from a WhatsApp link, pre-filled from the number
   (as admissions and Instinct do). Instinct dropped Flows after Meta blocked them for the account's trust tier.
4. **Tickets live in Chatwoot, self-hosted** (MIT core). Reuse check, 7 Dec: Zammad rejected (AGPL; its WhatsApp
   channel cannot send templates, so no reply after 24 hours); FreeScout rejected (AGPL; WhatsApp is a paid module).
   Chatwoot owns the school's WhatsApp number, the inbox, assignment and reassignment, labels, notes and templates.
   The platform builds no ticket list, status or answer flow of its own.
5. **Who sees a ticket:** the child's educator, the coordinator and the principal, and any of them can answer,
   a grievance included. Topics are open (absence, concern, grievance, admissions, transport, events, other), as
   Chatwoot labels; a ticket can be assigned and reassigned to a person.
6. **The platform is the record and the router.** It knows family, child and class; on a new conversation it finds
   the parent by phone and assigns the ticket in Chatwoot (team or agents for the child's class). A form with
   structured data (an absence's days) is also kept in the platform (`pii.parent_request`, channel `outside`) so it
   can show on the educator's day.
7. **Who may send** follows access: an educator to their own class; a coordinator to their sections; the whole
   school only for whole-school access.
8. **Nothing is sent to a real parent** until Nimish says so (brief rule 3 stands).

9. **Educators answer on the platform; Chatwoot stays free** (Nimish, 7 Dec card). Free Chatwoot shows every agent
   the whole inbox; the role limiting an agent to their own conversations is paid (about $19 an agent a month by a
   third-party review, unverified). So the office, coordinators and principal are Chatwoot agents; each educator
   sees and answers only their class's tickets on a platform page that reads and writes Chatwoot through its API.
   Paying for roles later is a switch, not a rebuild.

10. **A desk chat is seen by its class label, never by the parent's phone** (review of PR 1074, 7 Dec). One parent's
    phone can carry a sibling's chat in another class, or a grievance about no child. The router labels a new chat
    with the class of the parent's one active child; a parent with children in more than one class, or none, is left
    unlabelled for the office to label. An educator's page shows only chats labelled with a class of
    `pii.my_ticket_classes()`; the 'everything' reach sees all.
11. **Numbers:** the desk sends `+91` and spaces; the platform keeps ten digits. The Chatwoot router (the engine's
    only reader of desk numbers) turns an Indian number (`+91`/`91` + ten digits, or ten digits) into ten digits and
    leaves any other number for the office; `POST /desk/requests` takes ten digits only, as built.
12. **A form opened from the WhatsApp link files with channel `page`** (it is the parent's page); `outside` is only
    what the desk itself files through `POST /desk/requests`.

13. **A note about one child never lands in another class's chat** (review of PR 1087, 7 Dec). The relay posts a
    form into the parent's chat only as it stands when the chat's class labels are none, or exactly the class of
    the form's child. Otherwise (a sibling's class, or a form about no child in a class-labelled chat) it first
    takes the class labels off, so the chat falls to the office (item 10), then posts. The relay reads the
    child's name only through `pii.requests_to_relay`, which logs it: the engine has no grant on `pii.child`.
14. **The sign-in link is spent by a press, not by opening it** (review of PR 1088, 7 Dec). WhatsApp and scanners
    may fetch a link for a preview. Opening the link moves the token into a short httpOnly cookie and shows one
    button, "Open my family's page"; pressing it spends the link (as the staff's emailed links do). No link is sent
    to a real parent before this is built.
15. **The website is given no parents' phones to find chats by, and may only mark a sign-in link used**
    (independent review of the migration, 7 Dec). The planned door `pii.my_ticket_parents` is not built: item 10
    replaced it, and it would have shown an educator the phones of parents outside their class (a child whose
    paper they once uploaded counts as "theirs" in `my_ids`). The website's grant on `parent_wa_link` is
    `update (used_at)` only, as `password_link`, so a fault on the site cannot point a link at another family.
    A child's class is read on the school's day (`from_date <= day < to_date`), as `my_ids` reads it.
16. **A parent's pages are checked as a parent's** (CI on the built pages, 7 Dec). The rule "every page, route and
    action checks who is asking" holds for them through `requireParent`: every page and action under `app/parent`
    must call it, and a staff check does not open one. The sign-in page, the route that takes the token off the
    address, the press that spends the link and signing out are the parent's doors with no session. The educator
    site's layout rules (`Screen`, a main action and a next step) do not apply to a parent's own pages, as they do
    not to sign-in: those pages are a phone-width frame of their own.
17. **Only the coordinator and the principal see every class's chats** (Nimish, 7 Dec, decision card: "Coordinator
    and principal only"). The roles that see every class's desk chats, grievances included, are rows of
    `desk_reader`, seeded with `coordinator` and `head` for every school; a role is a reader only while a grant of it
    holds today. Everyone else, whatever else their role reads (special educator, mentor, ops, curriculum team,
    co-founder, deputy coordinator), sees only the chats labelled with a class they teach today
    (`my_ids('children', 'class')`). Co-founder and deputy coordinator are not readers because the card said "only";
    each is one row to add. `pii.my_ticket_classes()` reads it; the website cannot change it.

## Open (Nimish)
- The school's WhatsApp number and its Meta verification; where Chatwoot is hosted.
- Settled 7 Dec (item 17): who sees every class's chats.
- "The child's educator" is, in `my_ids('children', 'class')`, everyone with a grant for the class: class educator,
  assistant, cover educator, specialist and subject educator. So a PE specialist of K2 F sees K2 F's grievances. To
  confirm with Nimish before the educators' ticket page is built.
- Later, not blocking: `parent_wa_link.phone` is a phone number outside `pii` (as `parent_link.email` is); keep a
  hash instead. `parent_request_chat.tenant_id` is not tied to the request's tenant.

## Consequences
- Tickets #1063, #1064, #1065 are re-planned: #1063 becomes sign-in by WhatsApp link plus the parent's page;
  #1064 the forms opened from WhatsApp; #1065 (office list, answer and close) is dropped for Chatwoot.
- #1062's outside route stays and is what the Chatwoot webhook (or the WhatsApp side) posts to.
- `parent_request_reader` and the grievance-only rule in PR 1068's functions are replaced by the class rule in a new
  add-only migration in the slice.
- Added 7 Dec (install thread): the engine's desk settings (`CHATWOOT_URL`, `CHATWOOT_ACCOUNT_ID`, `CHATWOOT_API_TOKEN`,
  `CHATWOOT_INBOX_ID`, `CHATWOOT_WEBHOOK_SECRET`, `DESK_SIGN_IN_URL`) live in repository secrets and each engine deploy
  writes them into the server's `.env`, over ssh on stdin, as `ANTHROPIC_API_KEY` is. A secret not set leaves the
  server's line alone. `DESK_SEND` and `CHATWOOT_CLASS_TEAMS` are never written by a deploy: sending to parents stays
  a hand change on the server.
