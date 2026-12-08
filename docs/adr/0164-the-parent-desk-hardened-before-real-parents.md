# 0164 — The parent desk, hardened before real parents

Date: 2026-12-07. Status: decided by the orchestrator from the review follow-ups of ADR 0147's PRs (recorded under
"Follow-ups" in the parent-desk handoff), at Nimish's ask that the desk be safe before `DESK_SEND` is turned on (thread
"Harden the parent desk before real parents"). No new screen. Only item 7 changes what a parent sees; it waits for Nimish's approval of a drawing.
Goal: none new — the lines of slice `parent-desk` must stay true once real parents write.

## Decided
1. **A malformed signature is a refusal, never a crash.** `router.signed` returns False for a signature that is not
   ASCII (`hmac.compare_digest` raises TypeError on a non-ASCII str, which answered 500). No migration.
2. **A replayed Chatwoot event routes once.** Chatwoot's `conversation_created` carries the conversation id as `id`,
   and a conversation is created once: the route runs `router.route` through `engine/api/idempotency.py`
   `run_idempotent`, flow `desk_route`, key the conversation id. A second call (Chatwoot's retry, or a captured signed
   call replayed inside the five-minute window) answers what the first answered and touches neither Chatwoot nor
   `parent_wa_link`: no second sign-in link. The shared `flow_run` table holds it; no new table.
3. **One request that fails to post never blocks the newer ones.** The relay posts each request inside its own
   savepoint; a request whose Chatwoot call or record fails is counted as waiting (tried again next run) and the run
   goes on. The command still prints counts only.
4. **A child's name is read, and logged, only for a request being posted.** Today `pii.requests_to_relay` logs every
   waiting child on every poll (a parent with no chat yet is logged every minute). Two doors replace it for the relay
   (migration 20270304130000, additive; the old door stays for its tests and is unused): `pii.relay_waiting(tenant,
   since)` → id and phone only, no child, no log; `pii.relay_request(request)` → the note's fields, logging the child
   (`relay_request`, actor `desk relay`), called only once the parent's chat is found.
5. **The parent's form takes real dates only and files a resend once.** A day must be `YYYY-MM-DD` and a real date
   (`infinity`, `2027-02-30`, a five-digit year → "days"); the two days are compared as dates, not text. A second
   identical send (same kind, child, days and words) within two minutes of the first, from another tab or a retry,
   files nothing and shows "Sent" (the button already stops a double press in one page, #1094).
6. **The home page's "Nothing is due now. Thank you." stays.** The follow-up (the sentence beside a large Balance) was
   settled by #1100 (Nimish, 7 Dec): the Balance carries "not due yet", so the sentence never sits beside a bare
   balance, and `u152` test 1b holds it. Nothing to change.
7. **Signing in from someone else's link (login CSRF) — waits for Nimish.** Anyone can send a parent their own valid
   link; pressing it signs the parent in as the sender's family, and what they then send goes to the sender's chat.
   Proposed: the press page names the number the link is for ("for the number ending 5601"), and a browser already
   signed in as another parent is told so before the press replaces it. A visible change to `/login/parent`: drawn
   for approval, built after `loop approve`. "Another parent" is decided by parent id, never by the last four digits
   (two numbers can end alike): `pii.wa_link_number_end` returns the link's parent with the four digits (migration
   20270304120000, changed before it merged).
8. **A sign-in link keeps no phone at all** (migration 20270304110000). The follow-up said "hash it", but a sha-256 of a
   ten-digit number is reversed by trying all 10^10 numbers in minutes: a hash is not protection. Instead
   `parent_wa_link.phone` is dropped. Opening a link goes through one door, `pii.open_wa_link(token_hash)` → parent id
   and that parent's phone today, spending the link in the same statement, only when the parent still has a phone that
   `pii.parent_by_phone` gives back to them. The website keeps reading `parent_wa_link` as it reads every table, but no longer writes it.
   A link lives 10 minutes, so a number changed inside those minutes signs the parent in with the new number: accepted.
9. **A request's chat belongs to the request's school.** `parent_request_chat (request_id, tenant_id)` references
   `pii.parent_request (id, tenant_id)` (a composite key, as other tenant tables), so a chat row cannot name another
   school's request. Same migration as item 8.

10. **A Chatwoot outage stops the relay and says so** (review of item 3). Asking Chatwoot for a parent's chat
    (`find_conversation`) fails the same way for every request when Chatwoot is down, refuses the token or breaks:
    no answer, HTTP 401, 403 or any 5xx (the adapter's `ChatwootError.status`: None for no answer). The relay then
    stops (the exception goes up; requests already posted stay recorded) and
    `engine desk relay` prints `relay stopped: <Chatwoot's error>` and exits 1, so n8n or cron sees a failure, not
    "waiting". A database connection lost (`psycopg.OperationalError`) stops it too. A failure inside one found chat
    (labels, the note, the record), or any other refusal of one parent's contact (e.g. HTTP 404 or 422 while
    finding or opening their chat), still leaves that request waiting and the run going on (item 3), but it is
    counted: the command adds the line `relay: <n> could not be posted` and exits 1. Neither line names anyone.
11. **The relay's door takes the school.** `pii.relay_request(tenant, request)` returns nothing for another school's
    request (the relay then counts it as failed). Same migration as item 4, amended before it merged.
12. **The engine loses the old relay door.** `pii.requests_to_relay` has no caller; app_engine's execute on it is
    revoked in the same migration, so the only way the engine reads a child for the relay is the logged one-at-a-time
    door. The function stays (additive) for its tests.

## Not now
- `DESK_SEND` stays off. Moving Chatwoot to the school's own server and the real number are Nimish's (ADR 0147).
- Items 4, 8, 9, 11 and 12 change the live database: their PRs merge only on Nimish's go.
