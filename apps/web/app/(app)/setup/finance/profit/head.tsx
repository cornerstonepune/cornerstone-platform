import type { ReactNode } from "react";
import { Screen } from "@/components/app-frame";
import { Crumbs } from "@/components/crumbs";
import Link from "@/components/link";
import { MonthBars, type Bar } from "@/components/month-bars";
import { Section } from "@/components/section";
import { ShareBar } from "@/components/share-bar";
import { StatTiles, type Stat } from "@/components/stat-tile";
import { rs } from "@/lib/money-format";
import { monthsBetween, sayMonths, type Period } from "../period";
import { BUSINESSES, MONTH, monthsOf, quarterOf, shiftMonth, yearOf } from "../words";
import { Entries, areFees, entriesOf, type Entry } from "./entries";
import { levels, linesByMonth } from "./levels";
import { moved, readFrom, sayList } from "./over-time";
import { headHref } from "./timed";

const inRs = (n: number) => rs(Math.round(n));
const QUARTERS = 5;
const INSIDE = 6;
/** What a head is made of: its kinds, else the businesses it was for, else who was paid. Only what it splits into more than one of. */
function inside(rows: Entry[]): { name: string; amount: number }[] {
  const by = [(r: Entry) => r.what.replace(/^Claims: /, ""), (r: Entry) => BUSINESSES[r.business].name, (r: Entry) => (areFees([r]) ? "" : (r.who ?? ""))];
  for (const key of by) {
    const sums = new Map<string, number>();
    for (const r of rows) sums.set(key(r), (sums.get(key(r)) ?? 0) + r.amount);
    if (sums.size < 2) continue;
    const list = [...sums].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
    return list.length <= INSIDE ? list : [...list.slice(0, INSIDE - 1), { name: `${list.length - INSIDE + 1} others`, amount: list.slice(INSIDE - 1).reduce((t, x) => t + x.amount, 0) }];
  }
  return [];
}

/** One head of the money on its own page (ADR 0322): its total for the period and the year, its months or its quarters as bars that open, what is inside it, and
 *  every entry. The page of every head of the profit and loss: a cost's stands under Money out, income's under Profit and loss. */
export async function HeadPage({ head, p, now: today, entity, bar, chart, page }: { head: string; p: Period; /** This month: a quarter is drawn whole up to it. */ now: string; entity: string | null; bar: ReactNode; chart?: string; page: number }) {
  const quarters = chart === "quarters";
  const first = [readFrom(p), quarters ? shiftMonth(quarterOf(p.to), -3 * (QUARTERS - 1)) : p.from].sort()[0];
  const last = quarters ? [monthsOf(p.to, "quarter")[1], [today, p.to].sort()[1]].sort()[0] : p.to;
  const [months, rows] = await Promise.all([linesByMonth(first, last, entity), entriesOf(head, p.from, p.to, entity)]);
  const cost = months.some((m) => m.lines.some((l) => l.head === head && l.side === "cost")) || !months.some((m) => m.lines.some((l) => l.head === head));
  const sum = (from: string, to: string, has: (l: { head: string; side: string; level: string }) => boolean) => months.filter((m) => m.month >= from && m.month <= to).reduce((t, m) => t + m.lines.filter(has).reduce((n, l) => n + l.amount, 0), 0);
  const mine = (from: string, to: string) => sum(from, to, (l) => l.head === head);
  const now = mine(p.from, p.to);
  const was = mine(...p.was);
  const when = sayMonths(p.from, p.to);
  const april = yearOf(p.from);
  const year = mine(april, p.to);
  const left = levels(months.filter((m) => m.month >= p.from && m.month <= p.to).flatMap((m) => m.lines));
  const kept = left.kept.some((r) => r.head === head);
  const whole = cost ? sum(p.from, p.to, (l) => l.side === "cost" && l.level !== "asset" && l.level !== "advance") : (left.income.all ?? 0);
  const unpaid = rows.filter((r) => !r.paid_on);
  const to = (month: string, span: Period["span"]) => headHref({ head, cost }, month, span, entity);
  const self = to(p.month, p.span);
  const big = Math.max(...months.map((m) => Math.abs(mine(m.month, m.month)))) >= 1e5;
  const show = (n: number) => (big ? (n / 1e5).toFixed(1) : (n / 1000).toFixed(1)).replace("-", "−");
  const says = (from: string, end: string) => `${sayMonths(from, end)}: ${mine(from, end) ? inRs(mine(from, end)) : "nothing entered"}`;
  const every: Bar[] = quarters
    ? Array.from({ length: QUARTERS }, (_, i) => shiftMonth(quarterOf(p.to), -3 * (QUARTERS - 1 - i))).map((q) => {
        const end = [shiftMonth(q, 2), last].sort()[0];
        return { key: q, label: sayMonths(q, shiftMonth(q, 2)).replace(/ \d\d(\d\d)$/, " ’$1"), value: mine(q, end), says: says(q, end), href: `${to(q, "quarter")}&chart=quarters`, on: q >= quarterOf(p.from) };
      })
    : monthsBetween(april, p.to).map((m) => ({ key: m, label: MONTH(m).slice(0, 3), value: mine(m, m), says: says(m, m), href: to(m, "month"), on: m >= p.from }));
  // the quarters before anything was entered are not drawn
  const bars = every.slice(quarters ? Math.max(0, Math.min(every.findIndex((b) => b.value), every.length - 2)) : 0);
  const parts = inside(rows);
  // a month nobody entered is not a cheaper one, so the period is not set beside the one before until every month is in
  const gaps = monthsBetween(p.from, p.to).filter((m) => !mine(m, m));
  const by = gaps.length ? "" : moved(now, was);
  const stats: Stat[] = [
    { id: "total", line: when, value: inRs(now), change: by ? `${by} ${by === "the same" ? "as" : "than"} ${sayMonths(...p.was)}` : now && gaps.length ? `nothing entered for ${sayList(gaps)}` : undefined },
    ...(april === p.from && p.span === "year" ? [] : [{ id: "year", line: `Since April, to ${MONTH(p.to)}`, value: inRs(year) }]),
    ...(kept || !whole ? [] : [{ id: "share", line: cost ? "Of all money out" : "Of all income", value: `${Math.round((now / whole) * 1000) / 10}%` }]),
    ...(!areFees(rows) && unpaid.length ? [{ id: "unpaid", line: "Not paid yet", n: unpaid.length, tone: "wait" as const }] : []),
  ];
  return (
    <Screen
      stage=""
      trail={<Crumbs parts={[cost ? { label: "Money out", href: `/setup/finance/out?month=${p.month}${p.span === "month" ? "" : `&span=${p.span}`}` } : { label: "Profit and loss", href: `/setup/finance/profit?month=${p.month}${p.span === "month" ? "" : `&span=${p.span}`}` }]} here={head} />}
      title={`${head} · ${when}`}
      purpose="Founders only. Press a bar to open that month."
    >
      {bar}
      <StatTiles label={head} stats={stats} />
      <div className={`grid items-start gap-[var(--space-4)] ${parts.length ? "lg:grid-cols-[2fr_1fr] [&>*]:m-0" : ""}`}>
        <Section title={quarters ? "Quarter by quarter" : "Month by month"} label="By month or quarter">
          <MonthBars
            aside={
              <span className="b-seg" data-segments="">
                <Link href={self} aria-current={quarters ? undefined : "true"}>Months</Link>
                <Link href={`${self}&chart=quarters`} aria-current={quarters ? "true" : undefined}>Quarters</Link>
              </span>
            }
            bars={bars} label={`${head} ${quarters ? "by quarter" : "by month"}`} unit={big ? "₹ lakh" : "₹ thousand"} show={show}
          />
        </Section>
        {parts.length ? (
          <Section title="What is inside" label="What is inside">
            <ul className="b-inside card">
              {parts.map((x) => (
                <li key={x.name}>
                  <ShareBar share={now ? (x.amount / now) * 100 : 0} label={`${x.name}: ${now ? Math.round((x.amount / now) * 100) : 0}% of ${head}`}>
                    <span className="flex justify-between gap-[var(--space-2)]"><span>{x.name}</span><span className="b-num">{inRs(x.amount)}</span></span>
                  </ShareBar>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
      <Entries head={head} rows={rows} when={when} page={page} href={(n) => `${self}&page=${n}`} />
    </Screen>
  );
}
