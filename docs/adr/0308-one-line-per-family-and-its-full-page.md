# 0308 — One line per family, and the family's full page

Date: 29 Dec 2026. Status: accepted (Nimish). Changes ADR 0186 and ADR 0187 (the Families table and its window) and ADR 0266 (the family's page stays
its one home; its tabs change).

Goal: none — anyone in the office opens a family and sees what it owes, what it asked and who it is, with nothing to explain;
`tests/u145-families.spec.ts`, `tests/u146-family.spec.ts`, `tests/u290-family-pay.spec.ts` and `tests/u308-raise-a-ticket.spec.ts` hold it.

## Why

Nimish, 29 Dec 2026, on the live page: "when I click on a family, ideally it should be the full family page that opens up"; of a WhatsApp button per parent, "What do I WhatsApp them?"; "the fees will have like fees of this year or next year, then the components of the fees, and then like some way to remind, some way to upload the payment"; "there needs to be like some way to raise a ticket"; "all the existing students, what is the relevance of having this [Onboarding form] column here?"; "there are three lines worth of space that one family is taking up". He saw the pages drawn (SO-console-rearranged) and answered "mostly approved" and "yes go ahead".

## What

1. **Families is one line per family**: the family, its children with their class, its parents, what it owes now, how late, and what waits for the office (a ticket open, a payment to check, a detail missing). The longest late come first. Next year's class, the onboarding form and each year's fees leave the list; they are on the family's page. A filter shows only when somebody is behind it.
2. **A family opens its full page**, never a window over the list. The old addresses (`?open=family:<id>`) go to it.
3. **The page has three tabs.** Fees comes first: late now, what is due next, paid this year; then a table a year with every fee, when it is due, paid, left and where it stands; then the payments. Changing a fee or adding a charge is folded away. Tickets and messages is one list, newest first, of what the family asked and what the school sent. Details holds the parents, the children and the onboarding form.
4. **Message is one window** for everything the office sends one parent by hand: to whom, about what (a late fee, daycare booking, the onboarding form, the sign-in link, something else), and the words. It replaces a button per parent per kind on the page. Nothing is sent from it: WhatsApp opens and the office presses send there.
5. **Raise a ticket** writes down what a parent said on the phone or at the gate as the same typed ticket the parent's own form makes (ADR 0273), so the same person answers it by the same time. The database's one door for it is `pii.raise_request`: the office only, logged, marked as written by the office. The parent can read the words in their app, and the window says so.
6. **Parents' numbers are in full on the family's page.** The list has shown them in full to the same people since ADR 0187; a mask on the page behind it hid them only from whoever was about to call.

## What it costs

Sending a sign-in link takes one press more (Message first). It is done rarely, and the buttons it needed on every family were what he asked to be rid of. Everything else in `docs/ux/nav/ways.json` takes as many presses as before, and raising a ticket (three) is new.
