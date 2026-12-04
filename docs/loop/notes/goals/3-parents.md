# Goal 3: Parents, on the admissions WhatsApp CRM

**Status:** PROPOSED 4 Dec 2026. A design page, not a build order. Part of `../goal-plan.md`. Nothing starts until Nimish agrees it.

## The goal in seven lines

| Line | |
|---|---|
| Outcome | Every child's parents can be messaged by the school on WhatsApp, and every message a parent sends lands with a named person who answers it |
| Check | Children with at least one parent record and a checked number: 0 of 72 → 72. Consent recorded: 0 → 72. One notice delivered to every parent: 0 → 72. Test messages from parents matched to the right child: → 95%*. Parent messages that became a task with an owner: → 100% |
| Touches | The admissions CRM (a second desk in it); in the platform: a parent record, a notice record, one adapter, the task rail |
| Must not touch | Curriculum, assessment, the engine's four workflows, the admissions desk's own screens |
| Needs first | Goal 1 (gates), goal 2 (task rail) |
| Nimish's gates | The five decisions below; wireframes for the parent section on the child page; going live with real parents |
| Stop rule | Three failed attempts, one rescue, back to planning |

## What the CRM already does (read in its code, 4 Dec)

Repo: `cornerstonepune/cornerstone-admissions`, a fork of the MIT-licensed `wacrm`, 0 commits behind the original, 84 ahead (the admissions product). About 76,800 lines plus 33,800 of tests, with its own CI.

| Need | In the CRM today | Where |
|---|---|---|
| A second desk with its own number and staff | Yes by design: every row carries an account, one WhatsApp number per account, row rules per account | migration 017, `docs/multi-waba.md` |
| Shared inbox, assign a conversation, open / pending / closed | Yes | migration 001 |
| Add or update a contact from outside | Yes | `POST /api/v1/contacts` |
| Send an approved template message from outside | Yes | `POST /api/v1/messages` |
| Send one notice to many, with delivered / read per person | Yes (by tag, custom field or list). The screen is hidden in the fork, not deleted | broadcasts, `broadcast_recipients` |
| Tell an outside system "a parent wrote" and "your message was delivered / read" | Yes, signed web calls | `src/lib/webhooks/events.ts` |
| Tell an outside system "conversation assigned / closed" | **No.** Two events to add | same file |
| Consent, opt-out, STOP | **No.** Nothing in the database | checked by search |
| Free-text reply blocked after WhatsApp's 24-hour window | On the screen only; the server side was not checked | `message-composer.tsx` |
| Category, reply-time clock, ticket number | **No** | |

Two things not yet proven: that the stock inbox and outside calls keep two desks apart everywhere (the fork's admissions pages assume one desk), and that a contact's custom field can be set through the outside call.

## The design: who keeps what

A post office and a school register. The CRM is the post office: it knows phone numbers and carries messages. The platform is the register: it knows which parent belongs to which child. Neither copies the other's job.

- **Platform keeps** the parent record (in the private `pii` area, where names already live), the link parent ↔ child, consent, and what notice went to whom.
- **CRM keeps** one contact per phone number, the conversations, and the staff inbox. Each contact carries the platform's parent key, never a child's name.
- **The task rail keeps** who owes a reply and by when.

What this avoids building:
- No inbox, no WhatsApp plumbing, no template handling, no bulk sender in the platform. All exist in the CRM.
- No change to the CRM's "one phone, one contact" rule. Two parents of one child are two contacts; one parent of two children is one contact. The family link lives in the platform.
- No category or reply clock added to the CRM. Those sit on the task, which every other goal also uses.

## The five hand-overs (the contracts)

| # | From → to | The row or call | Exists? |
|---|---|---|---|
| 1 | Platform → CRM | Parent added or number changed: create or update the contact, tagged with the class | CRM side yes; platform side new |
| 2 | Platform → CRM | Send a template to one parent, or a notice to a class or the school | CRM side yes; platform side new |
| 3 | CRM → platform | "Delivered" and "read" for each message, written against the notice | CRM side yes; platform side new |
| 4 | CRM → platform | "A parent wrote": the platform finds the parent and child from the number and puts a task on the rail for the owner | CRM side yes; platform side new |
| 5 | CRM → platform | "Conversation closed": the task is marked done | **New on both sides** |

End-to-end scenario the orchestrator runs after the goal passes: a test parent writes "my child is unwell" → a task appears on the right person's My Day within a minute → they reply in the CRM inbox → the conversation closes → the task closes.

## What has to be added

In the CRM (small, inside its own repo and its own loop):
1. A consent flag and date on a contact; STOP turns it off; nothing but a reply goes to a contact without consent.
2. The 24-hour rule checked on the server, if it is not already.
3. Two outgoing events: conversation assigned, conversation closed.
4. A second account for the parent desk; a test that one desk cannot see the other's rows.
5. The notice screen shown again for the parent desk.

In the platform:
1. Parent record and parent ↔ child link in `pii`; consent beside it.
2. A notice record: what was sent, to whom, delivered, read.
3. One adapter that talks to the CRM (the only file allowed to).
4. A receiver for the CRM's calls that writes hand-overs 3, 4 and 5.
5. A parent section on the child page.

Staff answer parents in the CRM inbox. My Day shows the task with a link to the conversation. No second inbox is built.

## Decisions only Nimish can make

**Decided 4 Dec:** parents get a separate WhatsApp number; the product is first set up on a test number; admissions is not to be intermingled with this. Open: whether 'not intermingled' means a separate desk inside the admissions installation, or the parent desk's own copy of the CRM in its own repo with its own database (proposed: its own copy, forked from the original wacrm, so no admissions code or data is in it). Repo structure is to be agreed before any development.

1. **One number or two?** A separate WhatsApp number for parents (my recommendation: admissions enquiries and parent matters stay with different people and never mix), or the admissions number for both.
2. **Where are the 72 children's parent numbers today?** Creo, a sheet, or paper. That is what gets loaded.
3. **Who answers a parent?** The class educator, the office, or the coordinator; and the reply time the school promises.
4. **What do parents get in this phase?** My proposal: notices, absence messages and (after goal 6) gate and bus messages. The learning report waits for wave 5.
5. **How is consent taken?** A first WhatsApp message with a "Yes" button, or the admission form.

## Not known

- Meta's price per template message in India: not looked up.
- Whether the parent desk should be on the same hosting as admissions or its own. Same installation is the design's intent; it needs the two-desk test first.
- Languages for templates.
