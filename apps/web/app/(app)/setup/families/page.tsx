import { requireRight } from "@/lib/rights";
import { Screen } from "@/components/app-frame";
import { Avatar } from "@/components/avatar";
import { DataTable } from "@/components/data-table";
import { DetailPanel, parseOpen } from "@/components/detail-panel";
import { FilterBar } from "@/components/filter-bar";
import { EntityLink } from "@/components/entity-link";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import PlaceLink from "@/components/place-link";
import { ShareBar } from "@/components/share-bar";
import { GradeChip } from "@/components/grade-chip";
import { StatTiles } from "@/components/stat-tile";
import { ServiceChip, TicketChip, type TicketKind } from "@/components/service-chip";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { rs } from "@/app/(app)/fees/data";
import { Icon } from "@/lib/icons";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import "./families.css";
import { markDealtWith } from "./actions";
import { FamilyView, readFamily } from "./[id]/family-view";
import { familyList, familyStats, feePlans, nextYear, openExceptions, openTickets, type Exception, type FamilyLine, type Money, type Plan } from "./data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/setup/families";
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";

// each reason the office sees, in words: what it is and what to do (the reasons are the database's, `pii.family_exception`)
const REASON: Record<string, string> = {
  daycare_only: "Daycare only: the school record has no daycare-only child yet; nothing to fix; they stay in their family's row, dealt with or not.",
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
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-10-10" as "10-Oct". */
const dayMon = (iso: string) => `${iso.slice(8, 10)}-${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
/** A grade on its stage colour, then its campus in faint words; a space between them (a row reads "K1 Neev"). */
const Class = ({ code, grade, campus }: { code: string; grade: string; campus: string | null }) => (
  <>
    <GradeChip grade={code} label={grade} />
    {campus ? <>{" "}<span className="fam-camp">{campus}</span></> : null}
  </>
);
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
            <EntityLink kind="child" id={null}>{person(e.first, e.last)}</EntityLink>
            {e.sourceRow ? <span className={`${MUTED} block`}>row {e.sourceRow} of the file</span> : null}
          </span>
        </span>
      ),
    },
    {
      key: "family", label: "Family", keep: true, value: (e) => e.familyName,
      cell: (e) => (e.familyId ? <Link href={keepQ({ open: `family:${e.familyId}` })} data-open-key={`family:${e.familyId}`}><EntityLink kind="family" id={e.familyId} inside>{e.familyName ?? "Family"}</EntityLink></Link> : null),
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

  // a fee year is two columns, the year in each head (a head is one line of text): what is paid with its bar, and what is left
  const feeCells = (p: Plan): Column<FamilyLine>[] => [
    {
      key: `paid-${p.id}`, label: `${p.label} paid`, keep: true, num: true, width: "8rem",
      value: (f) => (f.money[p.id] ? f.money[p.id].paid : null),
      cell: (f) => {
        const m: Money | undefined = f.money[p.id];
        if (!m) return <span className={`${MUTED} fam-ln`}>no fees</span>;
        return (
          <span className="fam-money">
            <strong className="num fam-ln">{rs(m.paid)}</strong>
            <ShareBar band share={m.owed > 0 ? (m.paid / m.owed) * 100 : 0} rest={m.balance > 0 && m.lateSince ? "act" : "quiet"} label={`${rs(m.paid)} of ${rs(m.owed)} paid`} />
            <span className={MUTED}>of {rs(m.owed)}</span>
          </span>
        );
      },
    },
    {
      key: `balance-${p.id}`, label: "Balance", keep: true, num: true, width: "6.5rem",
      tone: (f) => { const m: Money | undefined = f.money[p.id]; return !m ? undefined : m.balance <= 0 ? "ok" : m.lateSince ? "act" : undefined; },
      value: (f) => (f.money[p.id] ? f.money[p.id].balance : null),
      cell: (f) => {
        const m: Money | undefined = f.money[p.id];
        if (!m) return <span className={`${MUTED} fam-ln`}>—</span>;
        if (m.balance <= 0) return <strong className="fam-ln fam-ok">paid up</strong>;
        return (
          <span className="fam-money">
            <strong className={`num fam-ln${m.lateSince ? " fam-late" : ""}`}>{rs(m.balance)}</strong>
            {m.lateSince ? <span className="fam-late">late since {dayMon(m.lateSince)}</span> : null}
          </span>
        );
      },
    },
  ];
  const familyName = (f: FamilyLine) => f.parents[0]?.last || f.parents[0]?.first || "Family";
  const familyColumns: Column<FamilyLine>[] = [
    {
      key: "family", label: "Family · parents", keep: true, width: "9rem",
      value: (f) => f.parents.map((p) => person(p.first, p.last)).join(" "),
      cell: (f) => (
        <span className="fam-money">
          <PlaceLink className="fam-name fam-ln" href={keepQ({ open: `family:${f.id}` })} data-open-key={`family:${f.id}`}><EntityLink kind="family" id={f.id} inside>{familyName(f)}</EntityLink></PlaceLink>
          <span className={MUTED}>
            {f.parents.map((p, i) => (
              <span key={i}>
                {i ? " · " : ""}
                <EntityLink kind="family" id={f.id}>{p.last && p.last !== f.parents[0]?.last ? person(p.first, p.last) : p.first}</EntityLink>
                {p.relation ? ` (${p.relation})` : ""}
              </span>
            ))}
          </span>
        </span>
      ),
    },
    {
      key: "phone", width: "6.5rem", label: "Phone", keep: true, value: (f) => f.parents.map((p) => p.phone).join(" "),
      cell: (f) => (
        <span className="fam-lines">
          {f.parents.map((p, i) => <span key={i} className={`num fam-ln${i ? " fam-faint" : ""}`}>{p.phone ?? "—"}</span>)}
        </span>
      ),
    },
    {
      // each child is a line of its own, and Class now and Next year draw the same lines at the same height, so a child reads across
      key: "child", label: "Child", keep: true, width: "5.25rem",
      value: (f) => f.kids.length + f.only.length,
      cell: (f) => (
        <span className="fam-lines">
          {f.kids.map((k, i) => <strong key={i} className="fam-ln"><EntityLink kind="child" id={k.id}>{k.first}</EntityLink></strong>)}
          {f.only.map((n, i) => <strong key={`o${i}`} className="fam-ln"><EntityLink kind="child" id={null}>{n}</EntityLink></strong>)}
        </span>
      ),
    },
    {
      key: "now", label: "Class now", keep: true, width: "8.5rem",
      value: (f) => f.kids.map((k) => words(k.ng, k.nc)).join(" "),
      cell: (f) => (
        <span className="fam-lines">
          {f.kids.map((k, i) => <span key={i} className="fam-ln">{k.ng && k.ngc ? <Class code={k.ngc} grade={k.ng} campus={k.nc} /> : <span className="fam-faint">—</span>}</span>)}
          {f.only.map((_, i) => <span key={`o${i}`} className="fam-ln fam-span"><span className="fam-out">Daycare only · not in the school record</span></span>)}
        </span>
      ),
    },
    {
      key: "next", label: "Next year", keep: true, width: "8.5rem",
      value: (f) => f.kids.map((k) => words(k.xg, k.xc)).join(" "),
      cell: (f) => (
        <span className="fam-lines">
          {f.kids.map((k, i) => (
            <span key={i} className="fam-ln">
              {k.xg && k.xgc ? (
                <>
                  <Class code={k.xgc} grade={k.xg} campus={k.xc} />
                  {k.xs === "office" ? <StatusChip state="approved" words="set by office" compact /> : null}
                </>
              ) : (
                <StatusChip state="toCheck" words="to fix" compact />
              )}
            </span>
          ))}
          {f.only.map((_, i) => <span key={`o${i}`} className="fam-ln" />)}
        </span>
      ),
    },
    ...plans.flatMap(feeCells),
    {
      key: "care", label: "Daycare · clubs", keep: true, width: "8rem",
      value: (f) => f.daycare.length + f.clubs.length,
      cell: (f) =>
        f.daycare.length || f.clubs.length ? (
          <span className="fam-chips">
            {f.daycare.map((d, i) => <ServiceChip key={`d${i}`} service="daycare" label={`${d.first} · Daycare ${d.hours} h`} />)}
            {[...new Set(f.clubs)].map((c) => <ServiceChip key={c} service="club" label={c} />)}
          </span>
        ) : null,
    },
    {
      key: "tickets", label: "Tickets", keep: true, width: "7.5rem",
      value: (f) => Object.values(f.tickets).reduce((a, b) => a + b, 0),
      cell: (f) =>
        Object.entries(f.tickets).length ? (
          <span className="fam-chips">
            {Object.entries(f.tickets).map(([k, n]) => (
              <span key={k} className="fam-ticket">{n} <TicketChip kind={k as TicketKind} /></span>
            ))}
          </span>
        ) : null,
    },
  ];
  // the stat strip, one brand material each: the older year's fees, the newer year's bill
  const [older, newer] = stats.plans.length > 1 ? [stats.plans[0], stats.plans[stats.plans.length - 1]] : [undefined, stats.plans[0]];

  return (
    <Screen
      stage="Families"
      title="Families"
      purpose="Every family on one page: children, fees for both years, daycare, open tickets, how to reach them."
    >
      {shown && opened ? (
        <DetailPanel
          modal
          summary={{ title: "", stats: [] }}
          open={{
            key: `family:${opened.id}`,
            kind: "child",
            title: shown.family.heading,
            heading: <EntityLink kind="family" id={opened.id}>{shown.family.heading}</EntityLink>,
            full: `${HERE}/${opened.id}`,
            closeHref: keepQ({}),
            lead: <FamilyView id={opened.id} family={shown.family} next={shown.next} />,
            tabs: [],
          }}
        />
      ) : null}
      {q.refused === "note" ? <Notice tone="terracotta" alert>A line is marked dealt with only with the office&rsquo;s note.</Notice> : null}
      <div className="fam-stats">
        <StatTiles
          label="Families summary"
          stats={[
            { id: "families", line: "Families", n: stats.families, value: `${stats.children} children · ${stats.siblings} with siblings` },
            ...(older
              ? [
                  { id: "collected", line: `${older.label} collected`, value: `${short(older.paid)} of ${short(older.owed)}` },
                  { id: "due", line: `${older.label} still due`, value: short(older.balance) },
                ]
              : []),
            ...(newer ? [{ id: "billed", line: `${newer.label} billed`, value: `${short(newer.owed)} · ${short(newer.paid)} collected` }] : []),
            { id: "daycare", line: "Daycare this month", n: stats.daycare, value: "children" },
            { id: "tickets", line: "Open tickets", n: stats.tickets },
          ]}
        />
      </div>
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
          <DataTable label="All families" columns={familyColumns} rows={families} rowKey={(f) => f.id} selected={(f) => opened?.id === f.id} limit={Math.max(1, families.length)} more={{ page: 1, href: () => HERE }} wide tableClass={`words fam-table fam-y${stats.plans.length}`} actionsWidth="6rem" actions={(f) => <Button asChild variant="outline" size="sm"><PlaceLink href={keepQ({ open: `family:${f.id}` })}>Details</PlaceLink></Button>} />
        ) : (
          <p className={`${MUTED} mt-2`}>Nobody matches.</p>
        )}
      </section>
      {open.length ? (
        <section aria-label="Not in the school record" className="mt-6">
          <h2 className="mb-1 text-body">Not in the school record</h2>
          <p className={`${MUTED} mb-2`}>Children the school&rsquo;s file lists but the record cannot place yet. Each says what it means and what the office does; mark it dealt with, with a note, when done.</p>
          <DataTable label="Not in the school record" columns={exceptionColumns} rows={open} rowKey={(e) => e.id} limit={Math.max(1, open.length)} more={{ page: 1, href: () => HERE }} wide />
        </section>
      ) : null}
    </Screen>
  );
}
