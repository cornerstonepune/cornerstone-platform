# Handoff: full-page-space (18 Dec 2026)

Nimish, 18 Dec 08:18-08:28 IST, 8 live screenshots: pages use half their width and run long; buttons stranded away from their task.
Thread "Use full page space across the console".

Batch 1 (this PR):
- Families: one line a parent; phone, WhatsApp and email open on a hover or tap over the name (new kit part `components/contact-peek.tsx`,
  card fixed to the screen so a table's scroll box never cuts it). Class now / Next year narrower; next year names the campus only when it
  changes (sr-only otherwise). Fee cell: paid with its bar under it, then late / to come. Onboarding column narrower.
- Every CSV upload (Upload payments, stock, catalogue, claims, objectives, activities) and Bank tally: `FileDrop` (components/drop-zone.tsx),
  the file and its button in one zone; the template help beside it (`.b-filestep`). Bank tally: tally as stat tiles beside the upload; empty
  lists side by side (`.b-empties`).
- Objective page: "Where it sits" no longer folded, first on the page: grade/subject/topic/capability as tags (`.b-attrs`), framework
  statements as a table (framework tag, code, words, fit chip, who linked). Phone: each statement a small card.
- Activity page: Objectives and Skills told apart (kind icon, count, one line on what each is, tinted columns).
- The bare sparkle is now an "AI draft" tag everywhere (`MachineMark`, title still "Made by the machine").
- Question bank (/library): "What children's answers propose" moved to a fold at the foot; a count chip by the title links to it; deciding
  one comes back with the fold open.
- Leave and Report a problem: form and its list side by side (`.b-pair`).
- Kit bug: phone card tick sat on the row's name (td.pick took the first-child's 1/-1 grid area, so `left: 0` measured from the content edge).

Not here: Notices / Messages / Tickets (other thread), My day, period panel, Fees list, receipt (thread "Fix My day, activity panel, fees and
receipt layouts"), demo data (cleanup thread).
Sweep: /tmp empty-half measure (share of 100 px bands whose content ends before 60% of the width); worst real pages after this PR: Upload
papers, Parent tickets dashboard, Documents, Assessments (empty-state pages on a seeded copy), Classes table, Stock. Batch 2.

## Follow-up (18 Dec, after PR 1710)
- Staging layout sweep (issue 1712): Families "Class now" at 8rem spilled 3px for "Nursery Gurukul" / "K2 Gurukul" / "PG Neev". Widened to 8.5rem.
- Live check 1440: a family row was still ~118px because each fee cell stacked paid / bar+percent / late / to come. The percent line is gone (bar right under the paid figure, percent in its title), so a cell is at most 3 lines.
- Live check, objective page: "Topic: none yet" sat beside a unit named in the trail (live objectives have a unit, rarely a topic row). The tag row now shows Unit (a link) and Topic only when held. The statements table gets fixed widths for framework/code/fit/linked-by, so "What it says" takes the rest instead of wrapping to 4 lines.
- Live check, Families at 390: FilterBar's phone strip (nowrap + scroll) put the second tag row beside the first, the card 150px tall with the chips cut off. Kit fix: a bar with 2+ tag rows wraps, each row scrolls itself (Families, Fees, Assessments, Parent notes).
- Batch 2 from the live empty-half sweep (21 pages, 1440 folded): Classes (80%) — `Screen panelHalf`: an open class takes half the page, its children a real table (was a 430px table, a blank middle and a 320px panel of cards). File a claim (78%) — from 1024px the bill is a dashed column on the left, details in two columns beside it. Leave/Feedback/Parent dashboard scored high only from short empty states: left as is. /stock and /stock/buy stayed on their loading skeleton for 20 s in the live sweep: not measured (worth a look by the stability thread).
- Known, not fixed: Families with the menu OPEN at a true 1440 is ~90px wider than its card (the Daycare column scrolls inside the card); closing it means dropping a column. Menu folded (Nimish's setting) fits.
- After PR 1713 live: Classes with the menu OPEN, an open class: the table (612px) was 25px wider than its half (587px in a 1470 window), Educators cut. Class 7.5rem, Grade 6rem, Children 6rem (-56px).
