# 0334 · A thing has one page, and the page is its story

2 January 2027. Status: accepted (Nimish, 2 Jan 2027, on the drawing of every page: "Build all, families first").
Goal: none — proved by apps/web/tests/u334-one-page-a-family.spec.ts and docs/ux/nav/jobs.json.

## Why

Nimish, 2 Jan: helping one parent with a message, a payment and a receipt, he "got lost". For any parent, to raise an invoice, change a fee, record a payment
and send a receipt "should be there in like one simple place, one page", and "multiple tabs doing different similar jobs" happens across the console. A parent's
story was cut into pieces kept in the pages of each tool: the family's three tabs, the Fees window's three, the full account, Remind, Receipts and seven Daycare tabs.

## Decided

1. **A family, staff member, child, test and lesson each has one page.** It reads from the top: what is open now, the facts, what happened. No tabs on a family.
2. **Open now**: each thing that waits is one card. It says what it is in a sentence, where it stands on its own short way (Invoice sent, Paid, Checked, Receipt
   sent), and has one main button, the next step. A step that waits is worded as what is to be done ("Receipt to send"); a step that is done, as done.
3. **What happened** is one list, newest first, of money, daycare, questions and messages, each with who did it, cut by tags. A payment keeps its receipt and its
   Fix there. A fee somebody took off stays there with why.
4. **A list points to the page.** It never does the job a second time in its own way. The same window opened from two places is fine; a second page is not.
5. **A payment a parent says they made is never confirmed by one press.** The window shows the amount to compare with the bank first.
6. **A window does one thing**, over the page it was opened from, and the page answers.
7. Nothing is sent to a parent from the page. Their WhatsApp opens with the words, and the office presses send there. Coming back redraws the page.

## Built here

The family's page. Booking, checking a parent's payment, clearing a cheque, answering a question and reversing a fee now answer on it. The pages that did these
jobs stay until the Families list points here for all of them; then they go, in this order: the Fees window, the full account, Remind.

## What it costs

The page is longer than a tab was. What waits is at the top, so the everyday jobs need no scrolling on a desk; on a phone the cards come first.
