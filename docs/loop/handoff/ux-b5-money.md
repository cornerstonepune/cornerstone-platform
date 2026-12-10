# Handoff: UX batch B5, fees, money and stock pages (ADR 0213)

Thread "Redesign fees, money and stock pages". PR 1431 (plan/ux-b5). Kit part SectionTabs came first (PR 1423).

## Done
- /fees: tab row (Families, Bank tally, Upload payments, Receipts, Daycare and clubs) replaces header buttons; facts carry the count in the label (fixes "23₹ 43.00 L"); families grouped by status under headings (overdue + due soon open, rest folded); ticks + "Remind on WhatsApp" → new /fees/remind (each chat opened by hand, nothing sent; max 40). Children plain text in that grid to keep a screen under 40 links; they link from Details.
- No more pages: receipts, bank tally, My claims, To approve/To pay, stock on hand. Card piles are DataTable grids (the name opens the panel); u120/u121/u123 follow.

## Left / known
- Done (PR 1441): /fees/[family] money edits are reviewed then confirmed: Change/Reverse on charges (ChangeLine, ReverseLine in [family]/confirm.tsx), Fix on payments (FixPayment), Bounced confirmed (ChequeMark). Trap: a type=button that becomes the submit at the same spot submits on the same click; give the buttons keys.
- u121 "worst case at 400 px" needed 44 px Back/Forward: fixed by kit PR 1419.
- P7 fails on /fees, /money, /stock: the h1 is the tab name ("Fees 2027-28", "My claims", "On hand"), pinned by u147, u185, u120, u123.

## /fees one table (PR after live review, 10 Dec)
- Families view: one table, tags for status/needs a check/grade, 20 rows then "show all"; By grade view (?view=grades) holds the grade money (u175 opens it). Row actions stay Details + Remind (u156).
- Left: at 390 the cards make the page 9.5 screens (cap 4); a phone-only row cap needs a kit answer.

## 2026-12-10 grade chip href
By grade cells use GradeChip href (kit 1464). Family grade chips stay unlinked (P6 link cap). Next: live check of /fees, /money, /stock one page at a time.

## 2026-12-10 child names
Fees Children column: first name, nowrap, full name in title. Left: /fees at 390 is 5.5 screens (cap 4).

## 2026-12-10 live probe
Live 1440: /fees 10 (Next due + actions spilled 4 px; widened to 11.75rem), By grade 12, Claims 12, Stock 12 (empty). Child names were already first names.

## 2026-12-10 live finish
Rules side-by-side kinds, New claim two columns, Fees phone cap 8 (globals.css [data-phone-cap]), Fees columns trimmed so 1487 doesn't cut the table. Next: re-probe live after deploy.

## 2026-12-10 live last
Rules and New claim 12 on live. Fees: cap 15 rows, child names wrap on phone cards, claim form items-start. Re-probe after deploy.

## 10 Dec night: New claim heading + parent clubs one table (plan/ux-b5-claim-care)
- Live probe (other thread): New claim 11 at 390 (1.6 screens without a heading); parent clubs 9-10 at 1440 (rows 60 px, equal-cell strip, one table per child).
- New claim: "What it was for" h2 between the bill and the details.
- Parent clubs: ONE table (Child column when 2+ children), fitted column widths, kit `.b-btn-sm` (compact button, full tap size on phones).
- Tests u169/u180: region-per-child locators became row locators naming child + club (same assertions). Nightly only; not run locally (needs engine + fake chatwoot).

## 10 Dec night: parent clubs fit (plan/ux-b5-clubs-fit)
- Live after 1512: New claim 12/12 at 1440 and 390 (1 screen). Parent clubs 11 at 1440 (table 1088 px in a 926 px page: cut sideways; 2 rows over 44 px from "3+" wrapping) and 11 at 390 (the Hindustani Classical Vocals chip overflows a 157 px card value).
- Fix: State + action folded into one "Place" column (chip "In it" beside its Stop button); club age dropped from the club cell (the Place cell says "From age 5" where it stops a join); strip words show only the time when the days share one; button shows a short month, its accessible name keeps the whole month; widths fit 58rem. Kit: phone cards let a name chip wrap.
- Hidden test tests/holdout/u169: region-per-child locators changed to child+club row locators, same assertions (1512 removed the per-child regions; this would have failed nightly).

## 10 Dec night: parent clubs heading word (plan/ux-b5-clubs-term)
- Live after 1520 (21:05 UTC): parent clubs 11 at 1440 (1.4 screens) and 390 (3.1); rows, width and cards now pass. Only P10 fails: the new column heading "Place" is a school term (probe TERMS) with no tip on the page. Heading is now "Joined".
