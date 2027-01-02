import type { ReactNode } from "react";
import { chargeLateFee, joinClub } from "@/app/(app)/fees/care/actions";
import { BookingForms } from "@/app/(app)/fees/care/booking-parts";
import type { Waiting } from "@/app/(app)/fees/care/data";
import { rs } from "@/app/(app)/fees/data";
import { setTransport } from "@/app/(app)/fees/transport/actions";
import type { BusPlace } from "@/app/(app)/fees/transport/data";
import { StopTransport, TransportDialog, type RouteOpt } from "@/app/(app)/fees/transport/dialogs";
import { monthWords } from "@/app/(app)/fees/transport/words";
import { PressWindow } from "@/components/press-window";
import { ActionButton } from "@/components/ui/action";
import type { Child } from "../data";
import type { Week } from "./story";

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";

/** What the window needs of the school. `care` (whoever keeps daycare): the month to book, how long a step is, the campus that takes children then, and the clubs.
 *  `bus` (whoever keeps fees): the routes that run, and the first month a change starts from. `from`: where its forms answer. */
export type Desk = { day: string; from: string; care: { month: string; step: number; campus: string | null; clubs: { id: string; name: string }[] } | null; bus: { month: string; routes: RouteOpt[] } | null };

/** One child's daycare, clubs and bus, booked, changed or stopped where the child is (ADRs 0334, 0338): each month's week as it stands, the month that can be booked, a
 *  club, and the bus. `open`: the list sent the office here for this child. */
export function CareWindow({ child: c, weeks, waits, bus, desk, open }: { child: Child; weeks: readonly Week[]; waits?: Waiting; bus: readonly BusPlace[]; desk: Desk; open?: boolean }) {
  const { care } = desk;
  const name = `${c.first} ${c.last}`.trim();
  const campus = care ? (waits?.campus ?? care.campus ?? c.nc) : null;
  const rides = bus.find((b) => !b.until);
  const part = (key: string, title: string, body: ReactNode) => <section key={key} className="grid gap-[var(--space-2)]" aria-label={title}><h3 className="m-0 font-semibold">{title}</h3>{body}</section>;
  const what = care && desk.bus ? "daycare, clubs and bus" : care ? "daycare and clubs" : "bus";
  return (
    <PressWindow press={weeks.length || bus.length ? "Change" : "Book"} small wide title={`${c.first}'s ${what}`} open={open}>
      <div className="grid gap-[var(--space-5)]">
        {weeks.map((w) => part(w.month, `Daycare, ${monthWords(w.month)}`, (
          <>
            {w.lateFee > 0 ? (
              <form action={chargeLateFee} className="flex flex-wrap items-center gap-[var(--space-2)]">
                <input type="hidden" name="booking" value={w.booking} /><input type="hidden" name="month" value={w.month} /><input type="hidden" name="from" value={desk.from} />
                <ActionButton kind="pay">Late fee {rs(w.lateFee)}</ActionButton>
                <span className={MUTED}>{monthWords(w.month)} was not paid by the 3rd. A press charges it once.</span>
              </form>
            ) : null}
            <BookingForms row={{ childId: c.id, name, campus: w.campus, slots: w.slots, fromOn: w.from }} waits={false} month={w.month} step={care?.step ?? 900} today={desk.day} from={desk.from} />
          </>
        )))}
        {care && campus && !weeks.some((w) => w.month === care.month) ? part("new", `Book daycare for ${monthWords(care.month)}`, <BookingForms row={{ childId: c.id, name, campus, slots: waits?.slots ?? [], fromOn: null }} waits month={care.month} step={care.step} today={desk.day} from={desk.from} />) : null}
        {care?.clubs.length ? part("club", `Join a club from ${monthWords(care.month)}`, (
          <form action={joinClub} className="flex flex-wrap items-end gap-[var(--space-2)]">
            <input type="hidden" name="child" value={c.id} /><input type="hidden" name="month" value={care.month} /><input type="hidden" name="from" value={desk.from} />
            <label className="b-field">Club<select name="club" required defaultValue=""><option value="">Choose one</option>{care.clubs.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
            <ActionButton kind="sign">Join</ActionButton>
            <p className={`${MUTED} m-0 basis-full`}>Only when the parent has said yes to you: it charges the month&apos;s fee.</p>
          </form>
        )) : null}
        {desk.bus ? part("bus", "Bus", (
          <>
            {bus.map((b) => <p key={`${b.route}${b.from}`} className="m-0">{b.route}, <span className="num">{rs(b.fee)}</span> a month{b.stop ? `, from ${b.stop}` : ""}. {b.until ? `Stops after ${monthWords(b.until)}.` : `Since ${monthWords(b.from)}.`}</p>)}
            <div className="flex flex-wrap items-center gap-[var(--space-2)]">
              <TransportDialog child={c.id} name={name} routes={desk.bus.routes} current={rides ?? null} month={desk.bus.month} from={desk.from} action={setTransport} />
              {rides ? <StopTransport child={c.id} name={name} route={rides.route} month={desk.bus.month} from={desk.from} action={setTransport} /> : null}
            </div>
          </>
        )) : null}
      </div>
    </PressWindow>
  );
}
