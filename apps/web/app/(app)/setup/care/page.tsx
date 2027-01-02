import { saveRates } from "@/app/(app)/fees/care/actions";
import { rates, REFUSED, SAID, type Rate } from "@/app/(app)/fees/care/data";
import { rs } from "@/app/(app)/fees/data";
import { saveRoute } from "@/app/(app)/fees/transport/actions";
import { routes, thisMonth, type Route } from "@/app/(app)/fees/transport/data";
import { RouteDialog } from "@/app/(app)/fees/transport/dialogs";
import { monthWords, REFUSED as BUS_REFUSED, SAID as BUS_SAID } from "@/app/(app)/fees/transport/words";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { PressWindow } from "@/components/press-window";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const field = (label: string, name: string, extra: Record<string, string | number | boolean | undefined> = {}) => (
  <label className="b-field">{label}<input name={name} required {...extra} /></label>
);
const NOW: Column<Route>[] = [
  { key: "name", label: "Route", keep: true, width: "14rem", value: (r) => r.name, cell: (r) => <strong>{r.name}</strong> },
  { key: "stops", label: "Stops", keep: true, value: (r) => r.stops || null },
  { key: "fee", label: "A month", keep: true, num: true, width: "8rem", value: (r) => rs(r.fee) },
  { key: "riders", label: "Children", keep: true, num: true, width: "7rem", value: (r) => r.riders },
  { key: "state", label: "Status", keep: true, status: true, width: "9rem", value: (r) => (r.active ? "runs" : "not running"), cell: (r) => <StatusChip state={r.active ? "inUse" : "stopped"} words={r.active ? "runs" : "not running"} compact /> },
];
const RATES: Column<Rate>[] = [
  { key: "age", label: "Age", keep: true, value: (r) => (r.toMonths === null ? `${r.fromMonths} months and over` : `${r.fromMonths} to ${r.toMonths} months`) },
  { key: "rupees", label: "A month, for each hour a day", keep: true, num: true, width: "16rem", value: (r) => rs(r.rupees) },
  { key: "from", label: "From", keep: true, width: "12rem", value: (r) => monthWords(r.from) },
];

// Daycare and bus prices (ADR 0338): what an hour of daycare costs by age, when parents can book, and the bus routes with their fee. Set a few times a year, so kept in School
// setup; who is in daycare or on the bus is the list on Daycare, clubs, bus. Rates to whoever keeps daycare, routes to whoever keeps fees.
export default async function CarePricesPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Daycare and bus prices" />;
  const [care, fees] = await Promise.all([requireRight("care"), requireRight("fees")]);
  if (!care && !fees) return <NotYours what="Daycare and bus prices" right />;
  const q = await searchParams;
  const [card, buses] = await Promise.all([care ? rates() : null, fees ? routes(await thisMonth()) : []]);
  const w = card?.window;
  const said = (q.said && SAID[q.said]) || (q.done && BUS_SAID[q.done]);
  const refused = q.refused && (BUS_REFUSED[q.refused] ? `${BUS_REFUSED[q.refused]} Nothing was changed.` : REFUSED[q.refused] ?? REFUSED.other);
  return (
    <Screen stage="" title="Daycare and bus prices" purpose="What daycare and the bus cost, and when parents can book.">
      {said ? <Notice tone="neem">{said}</Notice> : null}
      {refused ? <Notice tone="terracotta" alert>{refused}</Notice> : null}
      <div className="grid gap-[var(--space-5)]">
        {card ? (
          <Section title="Daycare" label="Daycare prices" aside={(
            <PressWindow key={said || ""} press="Change a price" small title="A new daycare price">
              <form action={saveRates} aria-label="Add a rate" className="grid gap-[var(--space-3)]">
                <input type="hidden" name="what" value="rate" />
                {field("From age (months)", "from_months", { inputMode: "numeric" })}
                {field("To age (months, empty: no upper age)", "to_months", { inputMode: "numeric", required: false })}
                {field("₹ a month, for each hour a day", "rupees", { inputMode: "decimal" })}
                {field("From month", "from", { type: "month" })}
                <p className="b-muted m-0">It starts next month at the earliest. Months already booked keep their price.</p>
                <div><Button type="submit">Save the price</Button></div>
              </form>
            </PressWindow>
          )}>
            {card.rates.length ? <DataTable label="Daycare prices" columns={RATES} rows={card.rates} rowKey={(r) => r.id} limit={card.rates.length} wide /> : <EmptyState>No price is set.</EmptyState>}
          </Section>
        ) : null}
        {w ? (
          <Section title="When parents can book" label="When parents can book" aside={(
            <PressWindow key={said || ""} press="Change the days" small title="When parents can book">
              <form action={saveRates} aria-label="Booking window" className="grid gap-[var(--space-3)]">
                <input type="hidden" name="what" value="window" />
                {field("Opens on day (1–28) of the month before", "opens_on_day", { inputMode: "numeric", defaultValue: w.opens_on_day })}
                {field("Closes on day (1–28)", "closes_on_day", { inputMode: "numeric", defaultValue: w.closes_on_day })}
                {field("Opening hours from", "opens_at", { type: "time", defaultValue: w.opens_at })}
                {field("Opening hours to", "closes_at", { type: "time", defaultValue: w.closes_at })}
                {field("Booked in steps of (minutes)", "step_minutes", { inputMode: "numeric", defaultValue: w.step_minutes })}
                <div><Button type="submit">Save the days</Button></div>
              </form>
            </PressWindow>
          )}>
            <p className="m-0">From day {w.opens_on_day} to day {w.closes_on_day} of the month before. Daycare is open {w.opens_at} to {w.closes_at}, booked in steps of {w.step_minutes} minutes.</p>
          </Section>
        ) : null}
        {fees ? (
          <Section title="Bus routes" label="Routes" aside={<RouteDialog from="" action={saveRoute} />}>
            {buses.length ? <DataTable label="Routes" columns={NOW} rows={buses} rowKey={(r) => r.id} limit={buses.length} wide actionsWidth="6rem" actions={(r) => <RouteDialog route={r} from="" action={saveRoute} />} /> : <EmptyState>No route yet. Add each route the school runs with its fee a month.</EmptyState>}
          </Section>
        ) : null}
      </div>
    </Screen>
  );
}
