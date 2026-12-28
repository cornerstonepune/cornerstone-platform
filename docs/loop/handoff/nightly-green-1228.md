# The fees-by-service test no longer goes wrong with the calendar
- Nightly red since 25 Dec 2026 (issue 1840): `u297-fees-by-service.spec.ts` step 2 expected ₹60,000 of school fees to pay now, the parent page showed ₹1,10,000. The page was right.
- Why: a payment clears the oldest charge first, across years (ADR 0161). The test's term fee was dated 9 days before today, and the made-up family's two ₹25,000 seat confirmations are due 15 Dec 2026. From 25 Dec the term fee was the younger, so ₹50,000 went to the seats.
- Fix: the term fee is due on 1 Dec 2026, always before the seats. No figure expected by the test changed, and no page or database function did.
- Live, 28 Dec 2026, read only: for every family, what the parent pages' functions give as due and as balance equals the office's views, by year and service.

# The other three nightly failures of 28 Dec 2026
- `test_password_rules`: the parents' sign-in gained `login/parent/yes` (ADR 0298). The list names it, and the test holds that it only answers yes or no.
- `u140` (a child's second copy): Next and Previous walk every paper they count, each at its own address (PR 1842). Skipping the second copy went from "1 of 3" to "3 of 3" and left it unreachable there. "The next paper to check" is the way that leaves out signed-off papers, and the test now holds that too. No page changed.
- `test_english_foundation`: the site hosting Cambridge's PDF refused the download (403). This repository is public, so the PDF is not kept here. Without it, everything but the comparison with Cambridge's words runs from the tracked index of codes; the comparison's last result (27 Dec) stands only while `docs/crosswalk/english-words-checked.json` matches the files, and the tests fail once one changes.
- Open: the school's own copy from the Cambridge School Support Hub, kept somewhere private, before the English drafts are next edited.

# Two more, found by the whole suite on this branch
A new test file (#1847) moved which tests share a machine, and two faults that had been hidden by luck showed. Any whole run after it can meet them.
- Real fault, staff pages: a class on a parent's question was said by its code ("G2 Gurukul") on My day, the bell and the class chats. It now reads "Grade 2 Gurukul" (`lib/ticket-words.ts`), and `u236` test 4 holds it. `u43` caught it because `u182` leaves a question open.
- Test out of date: `u32` allowed a count on the menu's "Today" line, which has been called "My day" since ADR 0266, so it failed whenever a voice note was left unconfirmed.
- Luck of the network: `test_generate` failed (27 and 28 Dec) most likely because the spelling dictionary is downloaded in the middle of a test and the download did not arrive (worked out from all three questions being refused; the log does not say). The engine now asks up to three times, which also helps an educator's save, CI keeps the file between runs, and the test prints its reasons.
- Real slowness, staff pages: the list of answers left out of the marks (`answer_left_out`) could be rebuilt for every answer, so a child's page and the papers waiting to be checked ran past the 7 s a page may take (`u2`, `u24`). Reproduced on a copy with stale table counts: more than 60 s, now about 0.1 s, same rows; larger tables and its limits are in the ADR. Migration 20270619090000, ADR 0302. It changes the live database's view; Nimish agreed on 28 Dec.
- `test_db_plans` guards against a list being read again for every answer. On empty tables Postgres expects one answer and loops over the view's new list, so the test failed. It now also asks with 2,000 answers in, where that is not allowed. Two reads are let off by name: `left_out` on empty tables only, and `papers`, which is read once for each question left out.
