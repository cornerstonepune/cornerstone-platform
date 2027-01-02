import { Button } from "@/components/ui/button";
import { changeBooking } from "./actions";
import type { Booking } from "./data";

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";

/** One month of one child's daycare, in the window on the family's page: the week's form and the cancel form. `waits`: no booking yet, last month's week
 *  filled in, for a parent who said yes to the office. */
export function BookingForms({ row: r, waits, month, step, today, from }: { row: Pick<Booking, "childId" | "name" | "campus" | "slots"> & { /** the day it begins when that is not the month's first */ fromOn: string | null }; waits: boolean; month: string; step: number; today: string; /** the family's page it is drawn on, where its answer goes */ from?: string }) {
  // a change counts from a date, in 10-day slabs (ADR 0173): the month's 1st when it has not started, its last day when over, else today
  const monthEnd = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const fromDefault = today < `${month}-01` ? `${month}-01` : today > monthEnd ? monthEnd : today; // always inside the month
  const own = r.fromOn ?? `${month}-01`; // the booking's own start: a change never moves it earlier
  const fromFor = fromDefault > own ? fromDefault : own;
  return (
  <div key={r.childId} className="grid gap-[var(--space-2)]">
    <form key={r.childId} action={changeBooking} className="grid justify-items-start gap-[var(--space-2)]">
      <input type="hidden" name="child" value={r.childId} />
      <input type="hidden" name="campus" value={r.campus} />
      <input type="hidden" name="month" value={month} />
      {from ? <input type="hidden" name="from" value={from} /> : null}
      <label className="flex flex-col">
        <span className={MUTED}>From</span>
        <input type="date" name="from_on" defaultValue={fromFor} min={own} max={monthEnd} aria-label={`Change of ${r.name} from`} />
      </label>
      {["Mon", "Tue", "Wed", "Thu", "Fri"].map((d, i) => (
        <div key={d} role="group" aria-label={d} className="flex flex-wrap items-center gap-x-[var(--space-4)] gap-y-[var(--space-1)]">
          <span className="w-8">{d}</span>
          {/* every range the booking has on this day, and an empty one to add: the form sends exactly these */}
          {[...r.slots.filter((s) => s.weekday === i + 1), null].map((s, n) => (
            <span key={n} className="flex gap-[var(--space-1)]">
              <input type="time" name={`start${i + 1}`} step={step} defaultValue={s?.start} aria-label={`${d} start ${n + 1} of ${r.name}`} />
              <input type="time" name={`end${i + 1}`} step={step} defaultValue={s?.end} aria-label={`${d} end ${n + 1} of ${r.name}`} />
            </span>
          ))}
        </div>
      ))}
      <Button type="submit" aria-label={waits ? `Book for ${r.name}` : `Change booking of ${r.name}`}>{waits ? "Book" : "Change"}</Button>
      <p className={MUTED}>{waits ? "Only when the parent has said yes to you: this books the month and charges its fee." : "A change counts in 10-day slabs: 1–10, 11–20, 21–end."}</p>
    </form>
    {r.slots.length ? <form action={changeBooking}>
      <input type="hidden" name="child" value={r.childId} />
      <input type="hidden" name="campus" value={r.campus} />
      <input type="hidden" name="month" value={month} />
      {from ? <input type="hidden" name="from" value={from} /> : null}
      <input type="hidden" name="cancel" value="1" />
      <Button type="submit" variant="outline" aria-label={waits ? `${r.name} is not continuing` : `Cancel booking of ${r.name}`}>{waits ? "Not continuing" : "Cancel booking"}</Button>
    </form> : null}
  </div>
  );
}
