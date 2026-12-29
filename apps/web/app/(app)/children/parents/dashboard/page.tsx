// SO-ticket-dashboard, /children/parents/dashboard (ADR 0233; design/wireframes/SO-ticket-dashboard.html): how the school is doing on parents' tickets.
// A stat row, filter tags (period, group by, late only) and ONE table whose rows are the chosen grouping, each with its last 8 weeks as a line. Built
// only from the kit. Every number comes from the database's `ticket_dashboard` doors, which keep to the caller's classes: an educator sees only
// theirs. No parent, no child and no words are on this page: a ticket holds none.
import { Screen } from "@/components/app-frame";
import { TicketsTabs } from "@/components/frame/tickets-tabs";
import { CueRow, CueTile, Fact, ticketCue } from "@/components/cue";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { FilterBar, type Segments } from "@/components/filter-bar";
import { GradeChip } from "@/components/grade-chip";
import { NotYours } from "@/components/not-yours";
import { Section } from "@/components/section";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { myDesk } from "@/lib/desk";
import { requireRight } from "@/lib/rights";
import { gradeOfLabel } from "@/lib/ticket-words";
import { duration, GROUPS, levelState, MISSED_RED, PERIODS, ticketDashboard, ticketTotals, type DashRow, type Group, type Period } from "@/lib/tickets";
import type { Column } from "@/lib/ux-rules";

const HERE = "/children/parents/dashboard";
type Props = { searchParams: Promise<Record<string, string | undefined>> };
const GROUP_WORDS: Record<Group, string> = { type: "Type", class: "Class", level: "Level", educator: "Educator" };

/** A row's last 8 weeks as a line: oldest at the left, drawn in the kit's ok colour. A flat zero week is a flat line, never a gap. */
function Spark({ values, label }: { values: readonly number[]; label: string }) {
  const W = 72;
  const H = 24;
  const top = Math.max(1, ...values);
  const pts = values.map((v, i) => `${((i * W) / Math.max(1, values.length - 1)).toFixed(1)},${(H - 2 - (v / top) * (H - 4)).toFixed(1)}`).join(" ");
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} data-spark="" fill="none" stroke="var(--state-ok)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round">
      <polyline points={pts} />
    </svg>
  );
}

/** A row's name with its cue: a subject's tile, a class's chip, a level's chip. */
function Named({ by, r }: { by: Group; r: DashRow }) {
  if (by === "type") return <CueRow lead={<CueTile cue={ticketCue(r.group_key)} quiet />} title={r.group_label} />;
  if (by === "class" && r.group_key.startsWith("class-")) return <GradeChip grade={gradeOfLabel(r.group_key)} label={r.group_label} />;
  if (by === "level" && Number(r.group_key)) return <StatusChip state={levelState(Number(r.group_key))} words={r.group_label} compact />;
  return <>{r.group_label}</>;
}

export default async function TicketDashboard({ searchParams }: Props) {
  await requireStaff();
  if (!(await requireRight("tickets"))) return <NotYours what="Parent ticket numbers" right />;
  const q = await searchParams;
  const period: Period = (Object.keys(PERIODS) as Period[]).find((p) => p === q.period) ?? "30";
  const by: Group = GROUPS.find((g) => g === q.by) ?? "type";
  const lateOnly = q.show === "late";
  const days = PERIODS[period].days;
  const [rows, totals, desk] = await Promise.all([ticketDashboard(days, by), ticketTotals(days), myDesk()]);
  const lateTotal = rows.reduce((n, r) => n + r.late_now, 0);
  const shown = lateOnly ? rows.filter((r) => r.late_now > 0) : rows;

  const label = `Tickets in ${period === "term" ? "the term (90 days)" : PERIODS[period].words}`;
  const stats = [
    { id: "tickets", n: totals?.tickets ?? 0, line: label.replace(/^Tickets/, "tickets"), icon: "tickets" as const },
    { id: "on-time", line: "replied on time", icon: "done" as const, value: totals?.missed_pct == null ? "—" : `${Math.round(100 - totals.missed_pct)}%` },
    { id: "first-reply", line: "median first reply", icon: "late" as const, value: duration(totals?.median_first_reply_minutes) },
  ];
  const segments: Segments[] = [
    { name: "period", label: "Period", options: (Object.keys(PERIODS) as Period[]).map((p) => ({ value: p, label: PERIODS[p].words })), value: period },
    { name: "by", label: "Group by", options: GROUPS.map((g) => ({ value: g, label: GROUP_WORDS[g] })), value: by },
    { name: "show", label: "Late", all: { value: "all", label: "All" }, options: [{ value: "late", label: "Late only", count: lateTotal, state: "act" }], value: lateOnly ? "late" : "all" },
  ];

  const nowrap = (s: string | number) => <span className="whitespace-nowrap">{s}</span>;
  const cols: Column<DashRow>[] = [
    { key: "group", label: GROUP_WORDS[by], keep: true, value: (r) => r.group_label, cell: (r) => (by === "educator" && r.group_key !== "-" ? <EntityLink kind="staff" id={null}>{r.group_label}</EntityLink> : <Named by={by} r={r} />) },
    { key: "tickets", label: "Tickets", keep: true, num: true, width: "5.5rem", value: (r) => r.tickets },
    { key: "open", label: "Open now", keep: true, num: true, width: "6.5rem", value: (r) => r.open_now },
    { key: "late", label: "Late now", keep: true, num: true, width: "6.5rem", value: (r) => r.late_now, cell: (r) => (r.late_now > 0 ? <span data-late-now={r.late_now}><StatusChip state="overdue" words={String(r.late_now)} compact /></span> : "0") },
    { key: "first", label: "First reply", num: true, width: "8rem", value: (r) => (r.median_first_reply_minutes == null ? null : duration(r.median_first_reply_minutes)), cell: (r) => nowrap(duration(r.median_first_reply_minutes)) },
    { key: "resolve", label: "Time to close", phone: false, num: true, width: "9rem", value: (r) => (r.median_resolve_minutes == null ? null : duration(r.median_resolve_minutes)), cell: (r) => nowrap(duration(r.median_resolve_minutes)) },
    {
      key: "missed",
      label: "Missed",
      num: true,
      width: "7rem",
      value: (r) => (r.missed_pct == null ? null : `${Math.round(r.missed_pct)}%`),
      cell: (r) => (r.missed_pct == null ? "—" : <span className={`whitespace-nowrap ${r.missed_pct >= MISSED_RED ? "font-semibold text-[var(--state-late)]" : ""}`} data-missed={r.missed_pct >= MISSED_RED ? "high" : "ok"}>{Math.round(r.missed_pct)}%</span>),
    },
    { key: "reopened", label: "Reopened", keep: true, phone: false, num: true, width: "6.5rem", value: (r) => r.reopened },
    { key: "trend", label: "8 weeks", keep: true, width: "7rem", phone: false, value: (r) => r.weekly.join(" "), cell: (r) => <Spark values={r.weekly} label={`${r.group_label}: tickets a week for the last 8 weeks, ${r.weekly.join(", ")}`} /> },
  ];

  return (
    <Screen stage="" title="Parent tickets: how we're doing" purpose="" next={null}>
      <TicketsTabs />
      <StatTiles label="Parent tickets" stats={stats} />
      <Section title={`By ${GROUP_WORDS[by].toLowerCase()}`} count={shown.length} label="Parent ticket numbers">
        <FilterBar action={HERE} filters={[]} segments={segments} inline />
        {desk.every ? null : <Fact icon="class">You see only the classes you teach.</Fact>}
        {shown.length ? (
          <DataTable label={`Parent tickets by ${GROUP_WORDS[by].toLowerCase()}`} columns={cols} rows={shown} rowKey={(r) => r.group_key} limit={shown.length} />
        ) : (
          <EmptyState>{lateOnly ? "Nothing is late." : "No tickets in these days."}</EmptyState>
        )}
      </Section>
    </Screen>
  );
}
