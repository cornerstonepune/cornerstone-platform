// SO-care frames 4 and 5, /parent/care/<YYYY-MM>/<child id> (design/wireframes/SO-care.html, approved 7 Dec 2026; ADR 0159;
// ticket #1135): one child's daycare for one month, booked by the signed-in parent. The URL carries the child's id, never a
// name. Built from the kit (docs/frontend/DESIGN.md §0) on `BareFrame`, as /parent is: `Notice` (refusals with `alert`),
// `StatusChip` (with `words`), `Button`, the form fields as /parent/send draws them. No raw colour or size.
//
// What it reads: `requireParent()`; `parentChildren` (the name) and `parentCare(me.id, month)` and `parentCare(me.id, the
// month before)` (apps/web/app/parent/data.ts); campuses from `campus` (school-wide, readable). A month that is not
// "YYYY-MM", or a child that is not in `parentCare`'s rows (another family's, or no child), shows "This child is not on
// your family's record." and nothing else of the child (no name, no booking); never a 500.
//
// What it shows (frame 4, the window open; words exact where a test reads them):
//   * h1 "<first> <last>", then "Daycare, <Month YYYY>" (en-GB, e.g. "Daycare, January 2027");
//   * "Open till <closes, e.g. 25 Dec>. Times in <step>-minute steps, <opens_at> to <closes_at>." (from the window);
//   * Campus: one radio per campus (accessible name = the campus name), the booked campus chosen;
//   * the week (a client component beside this page): Monday to Friday, one range a day by default and "Add another time to
//     a day" for a second; each range is two `<input type="time" step={step*60}>` labelled "<Weekday> from" and "<Weekday> to"
//     ("Monday from", "Monday to"; a second range "Monday from, 2nd", "Monday to, 2nd"); filled from the live booking;
//     "Same as <last month's name>" (a button, shown when last month has a booked week) fills the week and the campus from it;
//     "Clear" empties it;
//   * as the parent types: "<h> hours a day · <w> hours a week" (h = w / 5, at most one decimal: "3.6", "3"), and the fee
//     "₹7,200 = 3.6 × ₹2,000" from `rate` (rounded to the rupee once, as `care_book` does); with the age words of the rate
//     row ("<first> is over 3: ₹2,000 a month per daily hour. A flat monthly fee: holidays do not change it."); no rate (no
//     birthday on record) → "The office needs <first>'s birthday before the fee can be shown." and no fee;
//   * the one primary button "Book <Month>" (submits `bookCare`); with a live booking also "Cancel <Month>" (quiet; submits
//     the empty week);
//   * after `?done=booked`: Notice "Booked. You can still change it until <closes>. The fee moves with it."; `?done=cancelled`:
//     "Cancelled. Nothing is charged for <Month>."; `?refused=<code>` (actions.ts `Refusal`): Notice `alert` with its sentence.
// Window closed (frame 5; `open` false): "<Month> bookings closed on <closes>." and "To add or change days, message the
//   school on WhatsApp. The office can change a booking; the fee follows." and, with a live booking, "Booked: <campus>,
//   <h> h a day, ₹<fee>." with its state (`paid`: StatusChip "Paid"; `checking`: "Checking"; `not_paid`: "Not paid");
//   no form, no Book button. Not yet open (today before `opens_on`): "<Month> bookings open on <opens>." and no form.
import { BareFrame } from "@/components/app-frame";
import { requireParent } from "@/lib/parent-session";

type Props = { params: Promise<{ month: string; child: string }>; searchParams: Promise<Record<string, string | undefined>> };

export default async function BookCarePage({ params, searchParams }: Props) {
  const me = await requireParent();
  void me;
  void params;
  void searchParams;
  void BareFrame;
  throw new Error("not implemented");
}
