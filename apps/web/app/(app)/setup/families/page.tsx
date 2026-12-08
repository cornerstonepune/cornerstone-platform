import { requireRight } from "@/lib/rights";
import { Screen } from "@/components/app-frame";
import { Avatar } from "@/components/avatar";
import { DataTable } from "@/components/data-table";
import { DetailPanel, parseOpen } from "@/components/detail-panel";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { ShareBar } from "@/components/share-bar";
import { StatTiles } from "@/components/stat-tile";
import { ServiceChip, TicketChip, type TicketKind } from "@/components/service-chip";
import { StatusChip } from "@/components/status-chip";
import { rs } from "@/app/(app)/fees/data";
import { Icon } from "@/lib/icons";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { markDealtWith } from "./actions";
import { FamilyView, readFamily } from "./[id]/family-view";
import { familyList, familyStats, feePlans, nextYear, openExceptions, openTickets, type Exception, type FamilyLine, type Money, type Plan } from "./data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/setup/families";
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";

// each reason the office sees, in words: what it is and what to do (the reasons are the database's, `pii.family_exception`)
const REASON: Record<string, string> = {
  daycare_only: "Daycare only: the school record has no daycare-only child yet; nothing to fix, they show in their family's row.",
  top_grade: "In the top grade: there is no next grade to place them in. Set where they go next, or mark this dealt with if they leave.",
  unknown_programme: "The file's programme word is not one the school knows. Open the family and pick the grade and campus.",
  two_grades: "The file gives two grades. Open the family and pick the right one.",
  no_campus: "The file gives no campus. Open the family and pick the campus.",
  name_matches_two: "The name matches two children. Open the family and check which child this is.",
  not_in_file: "The child is not in the file. Check whether they have left, or add them to the family.",
  two_families: "The child appears under two families. Open both and keep the right one.",
};
const person = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(" ");
const words = (grade: string | null, campus: string | null) => [grade, campus].filter(Boolean).join(" ");
/** ₹ 1.83 cr, ₹ 4.50 L, ₹ 12,345: the stat strip's short money. */
const short = (n: number) => (n >= 1e7 ? `₹ ${(n / 1e7).toFixed(2)} cr` : n >= 1e5 ? `₹ ${(n / 1e5).toFixed(2)} L` : `₹ ${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`);
const SHOW = {
  due: (f: FamilyLine) => Object.values(f.money).some((m) => m.balance > 0),
  care: (f: FamilyLine) => f.daycare.length > 0 || f.clubs.length > 0,
  tickets: (f: FamilyLine) => Object.keys(f.tickets).length > 0,
  record: (f: FamilyLine) => f.only.length > 0,
} as const;

// Families (SO-families, ADR 0187): one table of every family. Office only: the 'families' right.
export default async function FamiliesPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Families" />;
  if (!(await requireRight("families"))) return <NotYours what="Families" right />;
  const q = await searchParams;
  const [next, plans] = await Promise.all([nextYear(), feePlans()]);
  const tickets = await openTickets(me.email);
  const [open, stats, all] = await Promise.all([openExceptions(), familyStats(plans, tickets), familyList(q.q ?? "", next, plans, tickets, me.email)]);
  const show = q.show && q.show in SHOW ? (q.show as keyof typeof SHOW) : "";
  const families = show ? all.filter(SHOW[show]) : all;
  const count = (k: keyof typeof SHOW) => all.filter(SHOW[k]).length;
  // a family opens over the list (?open=family:<id>): its children corrected and its parents seen without leaving the page
  const opened = parseOpen(q.open);
  const shown = opened?.kind === "family" ? await readFamily(opened.id, me.email) : null;
  const keepQ = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ q: q.q, show: show || undefined, ...extra }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return p.size ? `${HERE}?${p}` : HERE;
  };

  const exceptionColumns: Column<Exception>[] = [
    {
      key: "child", label: "Child", keep: true, value: (e) => person(e.first, e.last),
      cell: (e) => (
        <span className="flex items-center gap-[var(--space-2)]">
          <Avatar name={person(e.first, e.last)} />
          <span>
            {person(e.first, e.last)}
            {e.sourceRow ? <span className={`${MUTED} block`}>row {e.sourceRow} of the file</span> : null}
          </span>
        </span>
      ),
    },
    {
      key: "family", label: "Family", keep: true, value: (e) => e.familyName,
      cell: (e) => (e.familyId ? <Link href={keepQ({ open: `family:${e.familyId}` })} data-open-key={`family:${e.familyId}`}>{e.familyName ?? "Family"}</Link> : null),
    },
    { key: "why", label: "What it means", keep: true, value: (e) => REASON[e.reason] ?? e.reason },
    {
      key: "act", width: "24rem", label: "Dealt with?", keep: true, value: () => "Mark dealt with",
      cell: (e) => (
        <form action={markDealtWith} className="flex items-center gap-[var(--space-1)]">
          <input type="hidden" name="id" value={e.id} />
          <input type="hidden" name="q" value={q.q ?? ""} />
          <input name="note" aria-label="Note" required placeholder="The office's note" className="b-field min-w-0 flex-1" />
          <button type="submit" className="b-btn">
            <Icon name="done" size={16} />
            Mark dealt with
          </button>
        </form>
      ),
    },
  ];

  const feeCell = (p: Plan): Column<FamilyLine> => ({
    key: `fees-${p.id}`,
    label: p.label,
    keep: true,
    width: "13rem",
    value: (f) => (f.money[p.id] ? f.money[p.id].owed : null),
    cell: (f) => {
      const m: Money | undefined = f.money[p.id];
      if (!m) return <span className={MUTED}>no fees</span>;
      return (
        <ShareBar share={m.owed > 0 ? (m.paid / m.owed) * 100 : 0} rest={m.balance > 0 && m.late ? "act" : "quiet"} paid label={`${rs(m.paid)} of ${rs(m.owed)} paid`}>
          <strong className="num">{rs(m.paid)}</strong> <span className={MUTED}>of {rs(m.owed)}</span> · {m.balance > 0 ? <span className="num">{rs(m.balance)} due</span> : "paid up"}
        </ShareBar>
      );
    },
  });
  const familyColumns: Column<FamilyLine>[] = [
    {
      key: "family", label: "Family", keep: true, width: "14rem",
      value: (f) => f.parents.map((p) => person(p.first, p.last)).join(" "),
      cell: (f) => (
        <span className="flex items-start gap-[var(--space-2)]">
          <Avatar name={person(f.parents[0]?.first ?? null, f.parents[0]?.last ?? null) || "Family"} />
          <span>
            <Link href={keepQ({ open: `family:${f.id}` })} data-open-key={`family:${f.id}`}>{person(f.parents[0]?.first ?? null, f.parents[0]?.last ?? null) || "Family"}</Link>
            {f.parents.map((p, i) => (
              <span key={i} className={`${MUTED} block`}>{person(p.first, p.last)}{p.relation ? ` (${p.relation})` : ""}</span>
            ))}
          </span>
        </span>
      ),
    },
    { key: "phone", width: "9rem", label: "Phone", keep: true, value: (f) => f.parents.map((p) => p.phone).join(" "), cell: (f) => f.parents.map((p, i) => <div key={i} className="num">{p.phone ?? "—"}</div>) },
    {
      key: "kids", label: "Children", keep: true,
      value: (f) => f.kids.length + f.only.length,
      cell: (f) => (
        <>
          {f.kids.map((k, i) => (
            <div key={i}>
              {[k.first, words(k.ng, k.nc)].filter(Boolean).join(" · ")}
              {k.xg ? (
                <>
                  {" → "}
                  {words(k.xg, k.xc)} <StatusChip state={k.xs === "office" ? "approved" : "spot"} words={k.xs === "office" ? "set by office" : "proposed"} compact />
                </>
              ) : (
                <> <StatusChip state="toCheck" words="to fix" compact /></>
              )}
            </div>
          ))}
          {f.only.map((n, i) => (
            <div key={`o${i}`}>
              {n} · <ServiceChip service="daycare" label="daycare only · not in the school record" />
            </div>
          ))}
        </>
      ),
    },
    ...plans.map(feeCell),
    {
      key: "care", label: "Daycare · clubs", keep: true, width: "12rem",
      value: (f) => f.daycare.length + f.clubs.length,
      cell: (f) =>
        f.daycare.length || f.clubs.length ? (
          <span className="flex flex-wrap gap-[var(--space-1)]">
            {[...new Set(f.daycare)].map((h) => <ServiceChip key={h} service="daycare" label={`Daycare · ${h} h a day`} />)}
            {[...new Set(f.clubs)].map((c) => <ServiceChip key={c} service="club" label={c} />)}
          </span>
        ) : null,
    },
    {
      key: "tickets", label: "Tickets", keep: true, width: "8rem",
      value: (f) => Object.values(f.tickets).reduce((a, b) => a + b, 0),
      cell: (f) =>
        Object.entries(f.tickets).length ? (
          <span className="flex flex-wrap gap-[var(--space-1)]">
            {Object.entries(f.tickets).map(([k, n]) => (
              <span key={k}>{n} <TicketChip kind={k as TicketKind} /></span>
            ))}
          </span>
        ) : null,
    },
  ];

  return (
    <Screen
      stage="Families"
      title="Families"
      purpose="Every family on one page: children, fees for both years, daycare, open tickets, how to reach them."
      panel={
        shown && opened ? (
          <DetailPanel
            summary={{ title: "", stats: [] }}
            open={{
              key: `family:${opened.id}`,
              kind: "child",
              title: shown.family.heading,
              full: `${HERE}/${opened.id}`,
              closeHref: keepQ({}),
              lead: <FamilyView id={opened.id} family={shown.family} next={shown.next} />,
              tabs: [],
            }}
          />
        ) : undefined
      }
    >
      {q.refused === "note" ? <Notice tone="terracotta" alert>A line is marked dealt with only with the office&rsquo;s note.</Notice> : null}
      <StatTiles
        label="Families summary"
        stats={[
          { id: "families", line: `Families · ${stats.siblings} with siblings`, n: stats.families, value: `${stats.children} children`, icon: "parent", tone: "quiet" },
          ...stats.plans.flatMap((p) => [
            { id: `paid-${p.label}`, line: `${p.label} paid of billed`, value: `${short(p.paid)} of ${short(p.owed)}`, icon: "done" as const, tone: "ok" as const },
            { id: `bal-${p.label}`, line: `${p.label} balance`, value: short(p.balance), icon: "money" as const, tone: p.balance > 0 ? ("wait" as const) : ("quiet" as const) },
          ]),
          { id: "daycare", line: "Daycare this month", n: stats.daycare, value: "children", icon: "child", tone: "quiet" },
          { id: "tickets", line: "Open tickets", n: stats.tickets, icon: "tickets", tone: stats.tickets ? "wait" : "quiet" },
        ]}
      />
      <FilterBar
        action={HERE}
        filters={[]}
        keep={{}}
        segments={{
          name: "show", label: "Show", value: show,
          all: { value: "", label: "All", count: all.length },
          options: [
            { value: "due", label: "Balance due", count: count("due") },
            { value: "care", label: "Daycare or clubs", count: count("care") },
            { value: "tickets", label: "Open tickets", count: count("tickets") },
            { value: "record", label: "Child not in record", count: count("record") },
          ],
        }}
        search={{ name: "q", value: q.q, placeholder: "Find a parent, child or phone", wide: true }}
      />
      <section aria-label="All families">
        {families.length ? (
          <DataTable label="All families" columns={familyColumns} rows={families} rowKey={(f) => f.id} selected={(f) => opened?.id === f.id} limit={Math.max(1, families.length)} more={{ page: 1, href: () => HERE }} tone={() => null} wide />
        ) : (
          <p className={`${MUTED} mt-2`}>Nobody matches.</p>
        )}
      </section>
      {open.length ? (
        <section aria-label="Not in the school record" className="mt-6">
          <h2 className="mb-1 text-body">Not in the school record</h2>
          <p className={`${MUTED} mb-2`}>Children the school&rsquo;s file lists but the record cannot place yet. Each says what it means and what the office does; mark it dealt with, with a note, when done.</p>
          <DataTable label="Not in the school record" columns={exceptionColumns} rows={open} rowKey={(e) => e.id} limit={Math.max(1, open.length)} more={{ page: 1, href: () => HERE }} tone={() => null} wide />
        </section>
      ) : null}
    </Screen>
  );
}
