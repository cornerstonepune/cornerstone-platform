# 0231 — The bank's credit alert e-mail becomes a bank line

Date: 2026-12-14. Status: proposed (slice 2 of the thread "Collect fees by UPI without gateway charges"). Follows ADR 0229
(a bank line that names a parent's claim records it), which Nimish chose on 14 Dec 2026 ("ICICI e-mail alerts,
auto-match"). Builds on ADR 0144 (the bank statement tally).
Goal: none — an engine job, proved by `packages/engine/tests/test_fee_alerts.py` and the hidden
`test_fee_alerts_hidden.py`; on live, by a pay link payment that shows as paid within ~15 minutes, with no upload.

## Context
ADR 0229 turns a bank line into a recorded payment only when the line names the parent's own claim. Today a line exists
only once the office uploads a statement. The bank already e-mails the school a credit alert for every electronic credit
(ICICI keeps e-mail alerts for all e-transactions; only SMS stops at Rs 500 or less from 7 Jan 2027). Reading those
alerts gives the line within minutes and costs nothing.

## Decision
1. **One mailbox, read only.** Alerts land in a mailbox that receives nothing else, a new `payments@` user (Nimish,
   14 Dec 2026, decision card "Where should ICICI credit alerts land for the console to read?" → "New payments@
   mailbox"), either straight from the bank or through a Gmail filter that forwards them. The engine
   reads it through the Gmail API with a token for **that mailbox only** (an OAuth refresh token for the mailbox, scope
   `gmail.readonly`), kept as the engine secret `ALERTS_GMAIL_TOKEN` with the client id and secret beside it. It does
   **not** reuse the admissions portal's domain-wide key: that key can act as every school mailbox, and a second copy on
   the engine server would widen what one leak exposes.
   **Amended 17 Dec 2026 (#1655).** That reason no longer holds: since ADR 0233 item 9 the engine server already holds
   the school's domain-wide service account (`GOOGLE_SERVICE_ACCOUNT_JSON`, authorised for `gmail.modify` among
   others), so a separate token narrows nothing, and it would leave Nimish a manual OAuth step and three secrets to
   paste. So: when the three `ALERTS_GMAIL_*` values are not set, the engine reads the mailbox named in config
   `fees.alerts.mailbox` as that service account (a JWT with `sub` = the mailbox, scope `gmail.modify`, the only Gmail
   read scope the account is authorised for; the code only lists and reads, never changes a message). The token path
   stays and wins when set. No mailbox in config, or no key, means no mailbox: `read-alerts` reads nothing.
2. **The bank's own signature decides.** A message counts only when a DKIM signature on it verifies (the engine checks
   it itself, with the bank's published key, never by trusting a header) and its `d=` domain is in config
   `fees.alerts.senders`, **and** that signature covers the `To` header, carries no `l=` (body length) tag, and the
   signed `To` names an address in `fees.alerts.to` (the inbox the bank alerts for the school's account). Why: every
   customer of the bank gets genuine signed alerts for their own account; without the `To` check a parent could
   forward one (a credit to their own account, with the UTR they claimed) and it would pass. `l=` would let text be
   added after the signed part. A forward that keeps the bank's message unchanged keeps the signature and its `To`.
   Anything else is counted `unsigned` and creates nothing. The From line, the subject and the body are never trusted
   on their own.
3. **A format we know, or nothing.** Each signed alert is read by a pattern for the bank's credit alert, built from a
   real sample. It must yield the credit date, the amount, the narration and a reference with a digit (the UTR). A
   debit, a message that does not match, or a match missing any of those is counted `unread` and creates nothing. No
   model reads mail. The format must also find the school's own account as the alert masks it (config
   `fees.alerts.account`, e.g. its last digits); an alert for any other account is `unread`.
4. **Into the same tally.** The lines go through the statement path: one `fee_bank_statement` per run that found lines
   (`file_name` "Bank alerts <date>", `loaded_by` "Bank alert e-mail (automatic)"), each line into `pii.fee_bank_line`,
   then `accept_claims` and `propose` exactly as for an upload (ADR 0229). A run that finds nothing writes nothing. The
   same alert read twice is the same line (the table's unique key).
5. **One credit, one line, whichever comes first.** A statement credit whose amount is an alert line's, dated within a
   day of it, and which names that alert line's reference (6+ characters with a digit), is counted `already`, not
   stored again; and the same the other way round, for an alert read after the statement was uploaded (the switch's
   first day, a token outage). One message that cannot be fetched or read never stops the run (`failed`); its error
   text is never printed, since the Actions log is public.
6. **When it runs.** A scheduled workflow every 15 minutes runs `engine fees read-alerts` on the engine server (the
   `care-carry.yml` pattern, group `engine-server`). It prints counts only (`read`, `unsigned`, `unread`, `new`,
   `accepted`), never a name, amount or reference. A switch, config `fees.alerts.on`, stays off until Nimish's OK.
   With the switch off, no config, or no token, the command does nothing and says why.

## Considered
- Forwarding to `admissions@`, which the admissions portal already reads: bank alerts would sit in Lakshmi's admissions
  Inbox, and fee money would cross into the admissions system, which by rule shares nothing with the console.
- Reusing the admissions domain-wide key: fewest steps for Nimish, but see item 1.
- Trusting Gmail's `Authentication-Results` header: it describes the last hop, which for a forward is the forwarder;
  checking the signature ourselves gives the same answer for a direct alert and a forwarded one.
- ICICI e-Collection (a virtual account per family, with an API): exact, but onboarding and an unpublished price
  (thread notes, 14 Dec).

## Not known yet (verify with the sample)
- The bank's sending and signing domain, and the alert's wording. Item 3's pattern is written only from a real alert.
- Whether every forward route keeps the bank's signature intact. Proved on live with the first forwarded alert.
