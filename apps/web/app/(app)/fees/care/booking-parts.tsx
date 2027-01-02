import { Avatar } from "@/components/avatar";
import { DataTable } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import Link from "@/components/link";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { WeekStrip } from "@/components/week-strip";
import { dayWords } from "@/lib/money-claims";
import type { Column } from "@/lib/ux-rules";
import { rs } from "../data";
import { changeBooking, chargeLateFee } from "./actions";
import type { Booking, Waiting } from "./data";
import { TellButton } from "./tell-button";

// The desk's Bookings tab, in parts (/fees/care): the month's table, one booking's forms, and who has not answered (ADR 0284).
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const hours = (h: string) => String(Number(h));

/** The month's bookings; `month` (YYYY-MM) goes back with a late fee's press. */
export const bookingColumns = (month: string): Column<Booking>[] => [
  {
    key: "child", width: "14rem", label: "Child", keep: true, value: (r) => r.name,
    cell: (r) => (
      <span className="flex items-center gap-[var(--space-2)]">
        <Avatar name={r.name} />
        <span>
          <EntityLink kind="child" id={r.childId}>{r.name}</EntityLink>
          <span className={`${MUTED} block`}>{r.campus}</span>
        </span>
      </span>
    ),
  },
  {
    key: "booked", width: "9rem", label: "Booked", keep: true, value: (r) => `${r.by} ${r.on}`,
    cell: (r) => (
      <span className="flex flex-wrap items-center gap-[var(--space-1)]">
        <StatusChip state={r.by === "parent" ? "spot" : "approved"} words={r.by === "parent" ? "by parent" : "by office"} compact />
        {r.changed ? <StatusChip state="waiting" words="changed" compact /> : null}
        {r.on ? <span className={`${MUTED} block`}>{dayWords(r.on)}</span> : null}
      </span>
    ),
  },
  { key: "week", width: "15rem", label: "Week", keep: true, value: (r) => r.week, cell: (r) => <WeekStrip days={[...new Set(r.slots.map((x) => x.weekday))]} words={r.week} /> },
  { key: "hours", width: "7rem", label: "Hours a day", keep: true, num: true, value: (r) => hours(r.hoursADay) },
  { key: "fee", width: "6rem", label: "Daycare", keep: true, num: true, lead: true, value: (r) => r.fee, cell: (r) => rs(r.fee) },
  {
    key: "payment",
    width: "14rem",
    label: "Payment",
    keep: true,
    status: true,
    value: (r) => r.payment,
    cell: (r) => (
      <span className="flex flex-wrap items-center gap-[var(--space-1)]">
        <StatusChip state={r.payment === "Paid" ? "done" : r.payment === "Checking" ? "waiting" : "overdue"} words={r.payment} />
        {r.payment === "Paid" && Number(r.lateFee) > 0 ? <StatusChip state="waiting" words="Paid late" /> : null}
        {r.notEnlisted ? <StatusChip state="overdue" words="Not enlisted: unpaid after the 10th" /> : null}
        {Number(r.lateFee) > 0 ? (
          <form action={chargeLateFee}>
            <input type="hidden" name="booking" value={r.bookingId} />
            <input type="hidden" name="month" value={month} />
            <Button type="submit" variant="outline" size="sm">Late fee {rs(r.lateFee)}</Button>
          </form>
        ) : null}
      </span>
    ),
  },
];

/** The week's edit form and the cancel form of the child whose row is open (kit DetailPanel). `waits`: no booking yet, last month's week
 *  filled in, for a parent who said yes to the office. */
export function BookingForms({ row: r, waits, month, step, today, from }: { row: Pick<Booking, "childId" | "name" | "campus" | "slots" | "fromOn">; waits: boolean; month: string; step: number; today: string; /** the family's page it is drawn on, where its answer goes */ from?: string }) {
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

// a child whose last month's week waits for the parent's yes (ADR 0284)
const WAITING: Column<Waiting>[] = [
  { key: "child", width: "14rem", label: "Child", keep: true, value: (r) => r.name, cell: (r) => <EntityLink kind="child" id={r.childId}>{r.name}</EntityLink> },
  { key: "week", width: "18rem", label: "Last month's week", keep: true, value: (r) => r.slots.map((s) => s.start).join(" "), cell: (r) => <WeekStrip days={[...new Set(r.slots.map((s) => s.weekday))]} words={[...new Set(r.slots.map((s) => `${s.start}–${s.end}`))].join(", ")} /> },
  { key: "state", width: "11rem", label: "Booking", keep: true, status: true, value: () => "Not booked yet", cell: () => <StatusChip state="waiting" words="Not booked yet" compact /> },
];

/** The parent's WhatsApp in one press, with the message and their own link written in (ADR 0280), beside the child who waits. */
const tellColumn = (month: string): Column<Waiting> => ({
  key: "tell", width: "18rem", label: "Remind", keep: true, value: (r) => r.parents.map((p) => p.first).join(", "),
  cell: (r) => (
    <span className="flex flex-wrap gap-[var(--space-2)]">
      {r.parents.length ? r.parents.map((p) => <TellButton key={p.id} href={`/fees/care/invite/${p.id}?month=${month}`} parent={p.first} />) : <StatusChip state="fixThis" words="No phone on record" compact />}
    </span>
  ),
});

/** Each child whose last month's week waits for the parent's yes. */
export function WaitingTable({ rows, href, selected, back, tell }: { rows: Waiting[]; href: (child: string) => string; selected?: string; back: string; /** the month to message about; null: this person may not make a parent's link */ tell: string | null }) {
  return (
    <div className="mt-[var(--space-4)]">
      <h2 className="mb-[var(--space-2)] text-body font-semibold">Waiting for the parent</h2>
      <p className="mb-[var(--space-2)]">Last month&apos;s hours, shown to the parent to check. Nothing is booked or charged until the parent presses Book. Press Book here only when the parent has said yes to you.</p>
      <DataTable
        label="Waiting for the parent"
        columns={tell ? [...WAITING, tellColumn(tell)] : WAITING}
        tone={() => "wait"}
        rows={rows}
        rowKey={(r) => r.childId}
        limit={rows.length}
        more={{ page: 1, href: () => back }}
        selected={(r) => r.childId === selected}
        actionsWidth="7rem"
        tableClass="words"
        actions={(r) => (
          <Button asChild variant="outline">
            <Link href={href(r.childId)} scroll={false} aria-label={`Book for ${r.name}`}>
              Book
            </Link>
          </Button>
        )}
      />
    </div>
  );
}
