// SO-care frames 4 and 5, /parent/care/<YYYY-MM>/<child id> (design/wireframes/SO-care.html, approved 7 Dec 2026; ADR 0159;
// ticket #1135): one child's daycare for one month, booked by the signed-in parent. The URL carries the child's id, never a
// name. Built from the kit (docs/frontend/DESIGN.md §0) in `ParentFrame`, as /parent is: `Notice` (refusals with `alert`),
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
//   * Campus: one radio per campus (accessible name = the campus name), the booked campus chosen; one campus only (ADR 0280): its name, no choice;
//   * the week (a client component beside this page): Monday to Friday, one range a day by default and "Add another time to
//     a day" for a second; each range is two `<input type="time" step={step*60}>` labelled "<Weekday> from" and "<Weekday> to"
//     ("Monday from", "Monday to"; a second range "Monday from, 2nd", "Monday to, 2nd"); filled from the live booking, else from last month's week (ADR 0284);
//     "Same as <last month's name>" (a button, shown when last month has a booked week) fills the week and the campus from it;
//     "Clear" empties it;
//   * as the parent types: "<h> hours a day · <w> hours a week" (h = w / 5, at most one decimal: "3.6", "3"), and the fee
//     "₹7,200 = 3.6 × ₹2,000" from `rate` (to the nearest rupee once, as `care_book` does); a week that is one range from
//     opening to closing every weekday adds " less 5% for a full day" (ADR 0173; the percent is config care.full_day_discount); with the age words of the rate
//     row ("<first> is over 3: ₹2,000 a month per daily hour. A flat monthly fee: holidays do not change it."); no rate (no
//     birthday on record) → "The office needs <first>'s birthday before the fee can be shown." and no fee; with no live booking
//     the week is not shown at all, only the notice asking for the date of birth (ADR 0248 item 2);
//   * the one primary button "Book <Month>" (submits `bookCare`); with a live booking also "Cancel <Month>" (quiet; submits
//     the empty week);
//   * after `?done=booked`: Notice "Booked. You can still change it until <closes>. The fee moves with it."; `?done=cancelled`:
//     "Cancelled. Nothing is charged for <Month>."; `?refused=<code>` (actions.ts `Refusal`): Notice `alert` with its sentence.
// Window closed (frame 5; `open` false): "<Month> bookings closed on <closes>." and "To add or change days, message the
//   school on WhatsApp. The office can change a booking; the fee follows." and, with a live booking, "Booked: <campus>,
//   <h> h a day, ₹<fee>." with its state (`paid`: StatusChip "Paid"; `checking`: "Checking"; `not_paid`: "Not paid");
//   no form, no Book button. Not yet open (today before `opens_on`): "<Month> bookings open on <opens>." and no form.
import Link from "@/components/link";
import { ParentFrame, ParentHead } from "@/components/parent-frame";
import { Card } from "@/components/cards";
import { Notice } from "@/components/parts";
import { ServiceChip } from "@/components/service-chip";
import { Button } from "@/components/ui/button";
import { StatusChip } from "@/components/status-chip";
import { WeekStrip } from "@/components/week-strip";
import { sql } from "@/lib/db";
import { school } from "@/lib/queries-coordinator";
import { parentPage } from "@/lib/parent-session";
import { CareHelp } from "../../care-help";
import { careCampus, careCampusWords, parentCare } from "../../../data";
import { notContinuing, type Refusal } from "./actions";
import { CareWeek } from "./care-week";
import { schoolToday } from "@/lib/school-clock";

type Props = { params: Promise<{ month: string; child: string }>; searchParams: Promise<Record<string, string | undefined>> };

const on = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).replace("Sept", "Sep");
const monthOf = (ym: string, year = false) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
const num = (n: number) => n.toLocaleString("en-IN");
const say = (n: number) => String(Math.round(n * 10) / 10);

export default async function BookCarePage({ params, searchParams }: Props) {
  const me = await parentPage();
  const { month, child } = await params;
  const q = await searchParams;
  const valid = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  const row = valid ? (await parentCare(me.id, `${month}-01`)).find((r) => r.child_id === child) : undefined;
  const [kid] = row ? await sql<{ first_name: string; last_name: string }[]>`select first_name, last_name from pii.parent_children(${me.id}) where child_id = ${child}` : [];
  if (!valid || !row || !kid) {
    return (
      <ParentFrame me={me} trail={[["Fees", "/parent/pay"], ["Daycare"]]}>
        <ParentHead title="Daycare" line="This child is not on your family's record." />
      </ParentFrame>
    );
  }
  const at = await careCampus();
  const everywhere = await sql<{ id: string; name: string }[]>`select id, name from campus where tenant_id = ${school()} order by name`;
  // from its month on, the one campus daycare runs at (ADR 0280) is the only one offered; the database writes no other
  const campuses = at && `${month}-01` >= at.from ? [{ id: at.id, name: at.name }] : everywhere;
  const [disc] = await sql<{ percent: string | null }[]>`select value ->> 'percent' as percent from config where tenant_id = ${school()} and key = 'care.full_day_discount'`;
  const name = monthOf(month);
  const today = await schoolToday();
  const live = row.status === "booked";
  const refusals: Record<Refusal, string> = {
    closed: `${name} bookings have closed. To add or change days, message the school on WhatsApp.`,
    order: "A time ends before it starts.",
    hours: `Daycare is open ${row.opens_at} to ${row.closes_at}.`,
    steps: `Times are in ${row.step_minutes}-minute steps.`,
    overlap: "Two times on one day overlap.",
    empty: `Pick at least one time, or press Cancel to stop daycare for ${name}.`,
    office: "This month's booking was set up by the office. To change it, message the school on WhatsApp.",
    failed: "That could not be booked. Message the school on WhatsApp.",
  };
  const officeSet = live && row.slots.some((s) => s.from_on > `${month}-01`);
  const refused = q.refused !== undefined && Object.hasOwn(refusals, q.refused) && !(q.refused === "closed" && !row.open) ? refusals[q.refused as Refusal] : null;

  const [py, pm] = month.split("-").map(Number);
  const prev = `${pm === 1 ? py - 1 : py}-${String(pm === 1 ? 12 : pm - 1).padStart(2, "0")}`;
  const before = (await parentCare(me.id, `${prev}-01`)).find((r) => r.child_id === child);
  const last = before?.status === "booked" && before.slots.length ? { name: monthOf(prev), campusId: before.campus_id, slots: before.slots } : null;
  // last month's week, filled in for the parent to check and book: nothing is booked or charged until they do (ADR 0284)
  const usual = row.status === "proposed" ? row.slots : row.status === null && last ? last.slots : null;

  const rate = row.rate === null ? null : Number(row.rate);
  const from = row.rate_from_months === null ? 0 : row.rate_from_months / 12;
  const to = row.rate_to_months === null ? null : row.rate_to_months / 12;
  const age = from === 0 ? `under ${to}` : to === null ? `over ${from}` : `${from} to ${to}`;
  const rateWords =
    rate === null
      ? `The office needs ${kid.first_name}'s birthday before the fee can be shown.`
      : `${kid.first_name} is ${age}: ₹${num(rate)} a month per daily hour. A flat monthly fee: holidays do not change it.`;
  const campusName = everywhere.find((c) => c.id === row.campus_id)?.name;
  // the one chip of the month: what the parent owes when booked (Paid / Checking / Not paid), else where the month stands
  const chip =
    live && row.paid === "paid" ? <StatusChip state="approved" words="Paid" compact /> :
    live && row.paid === "checking" ? <StatusChip state="waiting" words="Checking" compact /> :
    live && row.paid === "not_paid" ? <StatusChip state="feeOverdue" words="Not paid" compact /> :
    live ? <StatusChip state="approved" words="Booked" compact /> :
    row.status === "cancelled" ? <StatusChip state="notYet" words="Not continuing" compact /> :
    usual && row.open ? <StatusChip state="waiting" words="Not booked yet" compact /> :
    <StatusChip state="notYet" words="Not booked" compact />;
  const days = [...new Set((live ? row.slots : row.open ? (usual ?? []) : []).map((x) => x.weekday))];
  const head = (
    <Card compact className="mb-4">
      <div className="b-head">
        <ServiceChip service="daycare" />
        {chip}
        <WeekStrip days={days} />
        {live ? <span className="b-head-fee">₹{num(Number(row.fee))}</span> : null}
      </div>
      {live && row.open ? <p className="b-muted">{campusName}, {say(Number(row.hours_a_day))} h a day</p> : null}
    </Card>
  );

  return (
    <ParentFrame me={me} child={child} trail={[["Fees", "/parent/pay"], [`Daycare, ${name}`]]}>
      <ParentHead title={`${kid.first_name} ${kid.last_name}`} line={`Daycare, ${monthOf(month, true)}: the hours you book set the month's fee.`} />
      {at ? <Notice tone="bamboo">{careCampusWords(at, today)}</Notice> : null}
      {head}
      {refused ? (
        <Notice tone="terracotta" alert>
          {refused}
        </Notice>
      ) : null}
      {q.done === "booked" ? <Notice tone="neem">Booked. You can still change it until {on(row.closes_on)}. The fee moves with it. <Link href="/parent/pay" className="underline">See your total and how to pay</Link> or <Link href="/parent/care/clubs" className="underline">choose clubs</Link>.</Notice> : null}
      {q.done === "cancelled" ? <Notice tone="neem">Cancelled. Nothing is charged for {name}.</Notice> : null}
      {row.open && row.status === "cancelled" ? (
        <Notice tone="neem">
          Not continuing in {name}. You can still book until {on(row.closes_on)}.
        </Notice>
      ) : null}
      {row.open && usual ? (
        <>
          <Notice tone="bamboo">
            These are {kid.first_name}&apos;s hours from {monthOf(prev)}. Nothing is booked or charged until you press Book {name}. Change anything you need first, by {on(row.closes_on)}.
          </Notice>
          <form action={notContinuing} className="mb-4">
            <input type="hidden" name="month" value={month} />
            <input type="hidden" name="child" value={child} />
            <input type="hidden" name="campus" value={row.campus_id ?? last?.campusId ?? ""} />
            <Button type="submit" variant="outline">
              Not continuing in {name}
            </Button>
          </form>
        </>
      ) : null}
      {row.open && officeSet ? (
        <p>This month&apos;s booking was set up by the office. To change it, message the school on WhatsApp.</p>
      ) : row.open && rate === null && !live ? (
        // ADR 0248 item 2: without a birthday there is no rate, and the database refuses the booking: say so before the week is filled in
        <Notice tone="bamboo">
          Before you can book, the school needs {kid.first_name}&apos;s date of birth: the fee depends on age. Send it to the school on WhatsApp; once the office adds it, this page opens for booking.
        </Notice>
      ) : row.open ? (
        <>
          <p className="mb-2">
            Open till {on(row.closes_on)}. Times in {row.step_minutes}-minute steps, {row.opens_at} to {row.closes_at}.
          </p>
          <CareWeek
            key={`${row.booking_id}`}
            month={month}
            child={child}
            monthName={name}
            campuses={campuses}
            campusId={row.campus_id ?? (usual ? (last?.campusId ?? null) : null)}
            slots={live ? row.slots : (usual ?? [])}
            step={row.step_minutes}
            opensAt={row.opens_at}
            closesAt={row.closes_at}
            rate={rate}
            fullDayPercent={Number(disc?.percent ?? 0)}
            rateWords={rateWords}
            live={live}
            last={last}
          />
        </>
      ) : today < row.opens_on ? (
        <p>
          {name} bookings open on {on(row.opens_on)}.
        </p>
      ) : (
        <>
          <p>{name} bookings closed on {on(row.closes_on)}.</p>
          <p className="mb-2">To add or change days, message the school on WhatsApp. The office can change a booking; the fee follows.</p>
          {live ? (
            <p>
              Booked: {campusName}, {say(Number(row.hours_a_day))} h a day, ₹{num(Number(row.fee))}.
            </p>
          ) : null}
        </>
      )}
      <CareHelp />
    </ParentFrame>
  );
}
