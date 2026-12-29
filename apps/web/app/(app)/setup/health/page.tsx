import { DAY_MONTH, dashed } from "@/lib/week";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { Fold } from "@/components/fold";
import { EmptyState } from "@/components/empty-state";
import { Section } from "@/components/section";
import { StatTiles, type Stat } from "@/components/stat-tile";
import { requireStaff } from "@/lib/auth";
import { needRight } from "@/lib/rights";
import { schoolZone } from "@/lib/school-clock";
import type { Column } from "@/lib/ux-rules";
import { failed, pulse, slowest, type Failed, type Slot, type Slow } from "./data";

// School setup › Live health (17 Dec 2026, the stability thread): is the console up, how fast, and is the database the
// reason when it is not. Every minute the engine asks the website's /health (the database through the website's own
// connection, the road every page takes) and counts a few rows itself (engine/checks/pulse.py); this page folds those
// minutes into hours beside the pages that could not load and the database's costliest work. Owners only (right `roles`).
export const dynamic = "force-dynamic";

const LIMIT = { web: 1000, db: 200 }; // ms: a page's budget is 1 s; counting 21 rows takes a few ms on a calm database
const ms = (v: number | null | undefined) => (v == null ? "" : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`);

export default async function HealthPage() {
  await requireStaff();
  await needRight("roles");
  const [p, errors, slow, zone] = await Promise.all([pulse(24), failed(24), slowest(), schoolZone()]);
  const HOUR = (iso: string) =>
    new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: zone }).replace(DAY_MONTH, dashed);

  const slots = [...(p?.slots ?? [])].reverse();
  const samples = slots.reduce((a, s) => a + s.samples, 0);
  const down = slots.reduce((a, s) => a + s.web_failed, 0);
  const up = samples ? Math.floor(((samples - down) / samples) * 1000) / 10 : null;
  const pagesFailed = errors.reduce((a, e) => a + e.n, 0);
  const worstWeb = Math.max(0, ...slots.map((s) => s.web_p95 ?? 0));
  const worstDb = Math.max(0, ...slots.map((s) => s.db_p95 ?? 0));
  const last = p?.last;
  const failedIn = new Map<string, number>();
  for (const e of errors) failedIn.set(e.hour, (failedIn.get(e.hour) ?? 0) + e.n);

  const stats: Stat[] = [
    { line: "Website up, last 24 h", value: up == null ? "no pulse yet" : `${up}%`, tone: up == null ? "quiet" : up >= 99.5 ? "ok" : "act", icon: "done" },
    { n: pagesFailed, line: "Pages that could not load, 24 h", tone: pagesFailed ? "act" : "ok" },
    { line: "Slowest hour, pages", value: ms(worstWeb) || "–", tone: worstWeb > LIMIT.web ? "act" : "ok" },
    { line: "Slowest hour, database", value: ms(worstDb) || "–", tone: worstDb > LIMIT.db ? "act" : "ok" },
    { line: "Connections now", value: last?.conns != null ? `${last.conns} of ${last.max_conns}` : "–", tone: "quiet" },
    { line: "Longest job now", value: last?.longest_s != null ? `${last.longest_s} s` : "–", tone: (last?.longest_s ?? 0) > 15 ? "act" : "quiet" },
  ];

  const hourCols: Column<Slot>[] = [
    { key: "at", label: "Hour", width: "8rem", keep: true, value: (s) => HOUR(s.at), cell: (s) => <span className="whitespace-nowrap">{HOUR(s.at)}</span> },
    { key: "up", label: "Site up", width: "6.25rem", num: true, keep: true, value: (s) => (s.samples ? `${Math.floor(((s.samples - s.web_failed) / s.samples) * 100)}%` : "") },
    { key: "failed", label: "Pages failed", width: "6.25rem", num: true, keep: true, lead: true, value: (s) => failedIn.get(s.at) ?? 0 },
    { key: "web50", label: "Page, usual", width: "6.25rem", num: true, keep: true, value: (s) => ms(s.web_p50) },
    { key: "web95", label: "Page, slow", width: "6.25rem", num: true, keep: true, value: (s) => ms(s.web_p95) },
    { key: "db50", label: "Database, usual", width: "6.25rem", num: true, keep: true, value: (s) => ms(s.db_p50) },
    { key: "db95", label: "Database, slow", width: "6.25rem", num: true, keep: true, value: (s) => ms(s.db_p95) },
    { key: "dbmax", label: "Database, worst", width: "6.25rem", num: true, value: (s) => ms(s.db_max) },
    { key: "eng", label: "Engine, slow", width: "6.25rem", num: true, value: (s) => ms(s.engine_p95) },
    { key: "conns", label: "Connections", width: "6.25rem", num: true, keep: true, value: (s) => s.conns_max },
    { key: "longest", label: "Longest", width: "6.25rem", num: true, value: (s) => (s.longest_s ? `${s.longest_s} s` : "") },
    { key: "jobs", label: "Engine jobs", width: "6rem", num: true, value: (s) => s.jobs_max },
  ];

  const errCols: Column<Failed>[] = [
    { key: "hour", label: "Hour", width: "8rem", keep: true, value: (e) => HOUR(e.hour), cell: (e) => <span className="whitespace-nowrap">{HOUR(e.hour)}</span> },
    { key: "route", label: "Page", keep: true, value: (e) => (e.route === "/" ? "Front page" : e.route) },
    { key: "kind", label: "Why", width: "12rem", keep: true, value: (e) => e.kind },
    { key: "n", label: "Times", width: "6rem", num: true, keep: true, lead: true, value: (e) => e.n },
  ];

  const slowCols: Column<Slow>[] = [
    { key: "query", label: "Statement", keep: true, value: (s) => s.query, cell: (s) => <code className="text-[length:var(--text-label)]">{s.query}</code> },
    { key: "calls", label: "Calls", width: "6rem", num: true, keep: true, value: (s) => s.calls },
    { key: "mean", label: "Average", width: "7rem", num: true, keep: true, value: (s) => ms(s.mean_ms) },
    { key: "max", label: "Worst", width: "7rem", num: true, keep: true, value: (s) => ms(s.max_ms) },
    { key: "total", label: "Total time", width: "7rem", num: true, keep: true, lead: true, value: (s) => `${s.total_s} s` },
  ];

  return (
    <Screen
      stage=""
      title="Live health"
      purpose="Is the console up and fast, and when it is not, is the database why. The engine checks every minute; times are your school's."
    >
      <StatTiles label="Live health, last 24 hours" stats={stats} />
      <Section title="Hour by hour" id="hours" why="Usual: half of the checks were faster than this. Slow: 95 of 100 were faster.">
        {slots.length ? (
          <DataTable label="Live health by hour" columns={hourCols} rows={slots} rowKey={(s) => s.at} />
        ) : (
          <EmptyState>{p ? "No pulse yet: the first check lands a minute after the engine starts." : "The engine did not answer; the pulse lives there. Try again in a minute."}</EmptyState>
        )}
      </Section>
      <Section title="Pages that could not load" id="failed">
        {errors.length ? <DataTable label="Pages that could not load" columns={errCols} rows={errors} rowKey={(e) => `${e.hour}${e.route}${e.kind}`} /> : <EmptyState>None in the last 24 hours.</EmptyState>}
      </Section>
      <Section title="The database's costliest work" id="slow">
        {/* the database's own words, for whoever builds the console: behind a press */}
        {slow.length ? <Fold summary={`The ${slow.length} costliest, in the database's own words`}><DataTable label="Costliest database statements" columns={slowCols} rows={slow} rowKey={(s) => s.query} /></Fold> : <EmptyState>The database does not keep these statistics here.</EmptyState>}
      </Section>
    </Screen>
  );
}
