# 0272 · Transport routes as a monthly service, and every fee in the admission document as a charge the office adds

Date: 2026-12-21 · Status: accepted (Nimish, 21 Dec 2026: "all the components that you see in the admission fee document and also
transportation ... a route is recorded and the transport fee is simply put in at a monthly level ... it becomes a legit entry and is
properly stored in the database, and then the invoice item also gets generated accordingly")
Goal: none — proved by packages/engine/tests/test_transport_charges.py, apps/web/tests/u272-transport.spec.ts and a live check

## Decision
1. **Routes.** `transport_route`: name, stops (words), fee a month, runs or not. The office keeps them on Fees › Transport (right `fees`).
   A fee change applies to months charged after it; a charged month keeps its amount (as a club's fee).
2. **A child on a route.** `transport_place`: child, route, pickup point, from month, last month. One route at a time; a move to another
   route ends the old place the month before. `transport_place_set` is the one door (join, move, stop). Stop reverses every live line
   from the stop month on; earlier months stay. A stop in the first month cancels the place (to_month = the month before).
3. **The money.** `transport_charge(month)`: one `fee_charge` a place a month, kind `service`, service `transport`, label
   "Transport · <route>, <Month YYYY>", the route's fee as it stands, in the fee plan covering the month, due on the last day of the month
   before (as daycare and clubs, ADR 0248 item 7). A whole month whatever day the child starts (no part-month). Joining charges the
   first month at once. `engine fees month-charges YYYY-MM --load`, run by `.github/workflows/month-charges.yml` at 06:00 IST on the 1st,
   charges next month for every transport place **and every club place**: before this, nothing charged a club after its first month.
4. **Every line of the fee document** (Fee Structure AY 2027-28, New Admissions) is a charge the office can add to a child's year from the
   family window (`fee_add_charge`): registration fee and admission fee (kind `one_time`, each once a year), seat booking advance
   (instalment 1), annual fee or the months left of it (an instalment), late payment fee (with why), referral and switching benefits
   (money off, with why; only holders of `fee_terms`, the founders). In a year the school works out (2027-28 on) the annual fee and the
   seat advance come from the fee rules (change them with Set agreed fee), so only one-time fees, late fees and benefits are added there.
   Tuition / Enrichment / Resources / Other are parts of the annual fee in the document, not separate charges. Daycare and clubs keep
   their own modules.
5. **Place in this year.** `year_place` gives a child a programme (grade, campus, joining date, why) in a year whose fee is the office's
   (rules `copied`: 2026-27), so a mid-year joiner such as one admitted in December for January has a home in this year. It charges
   nothing: the office adds the lines with Add a charge. A computed year is placed by the admission handover (ADR 0230).
6. **The bill.** No separate invoice document: every line shows at once on the family's fee window, the parent's Fees page, the
   statement and the pay link, and a recorded payment gets its receipt automatically (ADR 0165). A formal tax invoice is not built.

## Why
Transport was one copied line per child ("Transport 2026-27", ADR 0158) with no route, rate or way to add a child: a parent who paid
₹6,500 for January transport could not be recorded against anything. The office also had no way to add a fee line to a child in the
office's year, or to place a December admit in 2026-27.

## Consequences
- The 8 copied "Transport 2026-27" lines on live stay as they are (they are what the sheet said was owed); new months come from routes.
- Months are charged only for children the office puts on a route: until routes and riders are entered, the monthly run charges no
  transport. Club months from February 2027 are charged by the same run.
- Screen SO-transport (design/wireframes/SO-transport.html), built under the SO-* waiver.
