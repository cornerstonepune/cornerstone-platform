import { Screen } from "@/components/app-frame";
import { NotYours } from "@/components/not-yours";
import { StatTiles } from "@/components/stat-tile";
import { ActionLink } from "@/components/ui/action";
import { requireStaff } from "@/lib/auth";
import { moneyAccess } from "@/lib/money-access";
import { rs } from "@/lib/money-format";
import { requireRight } from "@/lib/rights";
import { billsOf } from "../bills/data";
import { financeSetup, mayFinance } from "../data";
import { periodOf, sayMonths, spanOf, type Span } from "../period";
import { PeriodBar } from "../period-bar";
import { HeadPage } from "../profit/head";
import { linesByMonth } from "../profit/levels";
import { Missing } from "../profit/missing";
import { overTime, readFrom } from "../profit/over-time";
import { Kept, TimedTable } from "../profit/timed";
import { aMonth } from "../words";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/setup/finance/out";

// Money › Money out (ADR 0322; Nimish, 29 Dec 2026: "each of the heads, like just say salaries ... should be clickable", "expenses for last month"): what the
// school spent in a month, a quarter or a year, a line a head beside the period before it, and what waits to be approved or paid. The same figures as the
// profit and loss, from the same read. `?head=` is one head on its own.
export default async function MoneyOutPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return <NotYours what="Money out" right />;
  const q = await searchParams;
  const setup = await financeSetup();
  const month = aMonth(q.month) ?? setup.month;
  const entity = setup.entities.find((e) => e.id === q.entity)?.id ?? null;
  const p = periodOf(month, spanOf(q.span), setup.month);
  const href = (to: { month?: string; span?: Span; entity?: string | null }) => {
    const e = to.entity === undefined ? entity : to.entity;
    const span = to.span ?? p.span;
    return `${HERE}?month=${to.month ?? month}${span === "month" ? "" : `&span=${span}`}${e ? `&entity=${e}` : ""}${q.head ? `&head=${encodeURIComponent(q.head)}` : ""}`;
  };
  const bar = (
    <PeriodBar p={p} now={setup.month} href={href} entities={setup.entities} entity={entity}>
      {q.head ? null : <><ActionLink kind="upload" href={`/setup/finance/bills?month=${month}&upload=1`}>Upload bills</ActionLink><ActionLink kind="upload" href={`/setup/finance/pay?month=${month}&upload=1`}>Upload salaries</ActionLink></>}
    </PeriodBar>
  );
  if (q.head) return <HeadPage head={q.head} p={p} now={setup.month} entity={entity} bar={bar} chart={q.chart} page={Number(q.page) || 1} />;

  const [months, { bills }, claims] = await Promise.all([linesByMonth(readFrom(p), p.to, entity), billsOf(null), moneyAccess(me)]);
  const g = overTime(months, p);
  const open = bills.filter((b) => b.state === "unpaid" || b.state === "late");
  const late = open.filter((b) => b.state === "late");
  const by = (list: typeof open) => rs(list.reduce((t, b) => t + b.amount, 0));
  const costs = g.rows.filter((r) => r.cost);
  return (
    <Screen stage="" title={`Money out · ${sayMonths(p.from, p.to)}`} purpose="Founders only. What the school spent, by what it went on. Press a line for its months and every bill, payslip or claim behind it.">
      {bar}
      <StatTiles
        label="Money out"
        stats={[
          { id: "spent", line: `Spent, ${sayMonths(p.from, p.to)}`, value: g.known.now ? rs(Math.round(g.out.now)) : "Not known yet" },
          { id: "bills", line: late.length ? "Bills to pay, some past their day" : "Bills to pay", value: by(open), tone: late.length ? "act" : open.length ? "wait" : undefined, href: "/setup/finance/bills" },
          { id: "approve", line: "Claims to approve", value: claims ? String(claims.counts.approve) : "Not read", tone: claims?.counts.approve ? "wait" : undefined, href: "/money/approve" },
          { id: "pay", line: "Claims to pay", value: claims ? String(claims.counts.pay) : "Not read", tone: claims?.counts.pay ? "wait" : undefined, href: "/money/pay" },
        ]}
      />
      {entity ? null : <Missing g={g} p={p} costs />}
      {costs.length ? (
        <section aria-label="What it went on">
          <TimedTable label="Money out" rows={[...costs, g.out]} p={p} entity={entity} whole={g.out.now} share="% of the whole" known={g.known} paid={g.paid} />
        </section>
      ) : null}
      <Kept g={g} p={p} entity={entity} />
    </Screen>
  );
}
