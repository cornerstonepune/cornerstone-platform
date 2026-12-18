# 0258 — Every message the system sends has a template the school can see and set

Date: 2026-12-18 · Status: accepted · Asked by: Nimish (18 Dec 2026, after the receipt email went with no view of its words: "every
communication that goes from the system should have a template associated with it")
Goal: none — proved by packages/engine/tests/test_message_templates.py and apps/web/tests/u258-message-templates.spec.ts

## Decision
1. A template is the words of one message: subject (email only) and body, with `{placeholders}` the sender fills. It is a `config` row
   `message.<key>.<channel>`, seeded `seed_once` from `supabase/seed/config.json` with the words the code sent before, so nothing a parent
   receives changes until someone edits it, and a deploy's settings load never writes over an edit.
2. Each row says who it goes to, where it is sent from, the placeholders it may use (`fills`, with what each means), the ones it must keep
   (`needs`) and a sample for the preview. Two rules, the same in `engine/core/templates.py` and `apps/web/lib/template-words.ts`:
   `{name}` is the sender's value; a line holding only an empty placeholder is left out (the reminder's pay line when links are off).
3. Notices › Message templates (`/notices/templates`) shows every template, its words beside what a parent sees filled with the sample,
   redrawn as the words change. Everyone with the right `notices` reads it; only an Owner (founder) saves. An edit that names a
   placeholder the message cannot fill, drops one it needs, or leaves an email without a subject is refused in words. The row keeps who
   changed it and when.
4. Amounts, dates, lines and links stay code's: a template places them, never computes them (a number is never words a person typed).
5. First on templates (this ADR's PR): the fee receipt email (`engine/fees/receipts.py`, also its preview), the receipt on WhatsApp
   (`fees/receipts/data.ts`) and the fee reminder on WhatsApp (`engine/fees/remind.py`). Next: the parent sign-in reply, ticket alert
   emails and phone alerts, staff invite and reset emails. The full list of senders on 18 Dec is in the thread's
   `message-templates/senders-today.md`. Notices are their own words already (each is written and tested before it goes).

## Not chosen
- A new table: `config` already has seed-once rows, a reader on both sides and the web's update grant; a table would add a migration and
  a third copy of the rules.
- Letting staff other than founders edit: these words reach every family.
- Free placeholders: a misspelt `{amout}` would reach a parent as braces.
