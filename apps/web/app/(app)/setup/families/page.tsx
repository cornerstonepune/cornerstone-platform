import { redirect } from "next/navigation";
import { RollLine } from "@/components/roll-line";
import { feeRollNow, schoolRoll } from "@/lib/roll";
import { myRights, requireRight } from "@/lib/rights";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { parseOpen } from "@/components/detail-panel";
import { FilterBar } from "@/components/filter-bar";
import { EntityLink } from "@/components/entity-link";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import PlaceLink from "@/components/place-link";
import { GradeChip } from "@/components/grade-chip";
import { ServiceChip } from "@/components/service-chip";
import { StatusChip, type State } from "@/components/status-chip";
import { rs } from "@/app/(app)/fees/data";
import { ActionButton } from "@/components/ui/action";
import { PrintChosen } from "@/components/print-chosen";
import { Tip } from "@/components/tip";
import { ContactPeek } from "@/components/contact-peek";
import { requireStaff } from "@/lib/auth";
import { formStatus } from "@/lib/joining-form";
import { namesMayShow } from "@/lib/queries-coordinator";
import { schoolToday } from "@/lib/school-clock";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import "./families.css";
import { markDealtWith } from "./actions";
import { Reminders } from "./reminders";
import { familyList, feePlans, nextYear, openExceptions, openTickets, type Exception, type FamilyLine, type Next } from "./data";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const HERE = "/setup/families";
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";

// each reason the office sees, as a short name and what it means and what to do (the reasons are the database's, `pii.family_exception`)
const REASON: Record<string, [string, string]> = {
  daycare_only: ["Daycare only", "The school record has no daycare-only child yet. Nothing to fix: they stay in their family's row, dealt with or not."],
  top_grade: ["In the top grade", "There is no next grade to place them in. Set where they go next, or mark this dealt with if they leave."],
  unknown_programme: ["Programme not known", "The file's programme word is not one the school knows. Open the family and pick the grade and campus."],
  two_grades: ["Two grades", "The file gives two grades. Open the family and pick the right one."],
  no_campus: ["No campus", "The file gives no campus. Open the family and pick the campus."],
  name_matches_two: ["Name matches two", "The name matches two children. Open the family and check which child this is."],
  not_in_file: ["Not in the file", "The child is not in the file. Check whether they have left, or add them to the family."],
  two_families: ["In two families", "The child appears under two families. Open both and keep the right one."],
  parent_to_confirm: ["Parent to confirm", "Admissions named this parent for a family already here. Add them on the family page only if they really are this family's parent."],
};
const person = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(" ");
const MISSING: State = "notYet";
/** How a family stands today, from its own lines: what is late, since when, and what waits for the office. */
/** What the record lacks: `what` is the tag, and whose it is waits on it (a family has several children, and a name is long). */
type Missing = { what: string; who?: string | null };
type Row = FamilyLine & { late: number; since: string | null; days: number; missing: Missing[] };
const DAY = 86_400_000;
const standing = (f: FamilyLine, next: Next | null, today: string): Row => {
  const owing = Object.values(f.money).filter((m) => m.balance > 0 && m.late > 0);
  const since = owing.map((m) => m.lateSince).filter((d) => d !== null).sort()[0] ?? null;
  return {
    ...f,
    late: owing.reduce((t, m) => t + Math.min(m.late, m.balance), 0),
    since,
    days: since ? Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${since}T00:00:00Z`)) / DAY)) : 0,
    missing: [
      ...f.kids.filter((k) => !k.born).map((k) => ({ what: "Birthday missing", who: k.first })),
      ...(next ? f.kids.filter((k) => !k.dayOnly && !k.xg && !k.xd).map((k) => ({ what: `No class for ${next.label}`, who: k.first })) : []),
      ...(f.parents.some((p) => p.phone) ? [] : [{ what: "No phone" }]),
      ...f.only.map((n) => ({ what: "Not in the record", who: n })),
    ],
  };
};
const SHOW = {
  late: (f: Row) => f.late > 0,
  tickets: (f: Row) => Object.keys(f.tickets).length > 0,
  claims: (f: Row) => f.claims > 0,
  missing: (f: Row) => f.missing.length > 0,
  care: (f: Row) => f.daycare.length > 0 || f.clubs.length > 0,
} as const;

// Families (SO-families, ADR 0187): one table of every family. Office only: the 'families' right.
export default async function FamiliesPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Families" />;
  if (!(await requireRight("families"))) return <NotYours what="Families" right />;
  const raw = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const q = { q: one(raw.q), show: one(raw.show), cls: one(raw.class), refused: one(raw.refused) };
  // a link from before ADR 0308 opened the family in a window here: it opens the family's page
  const old = parseOpen(one(raw.open));
  if (old?.kind === "family") redirect(`${HERE}/${encodeURIComponent(old.id)}${one(raw.tab) ? `?tab=${encodeURIComponent(one(raw.tab)!)}` : ""}`);
  // the families ticked for fee reminders (?remind=<id>&remind=<id>): a list of WhatsApp chats the office opens one by one
  const remind = new Set([raw.remind ?? []].flat());
  const mayRemind = (await myRights()).includes("fees");
  const [next, plans, JOINING, tickets, today] = await Promise.all([nextYear(), feePlans(), formStatus(), openTickets(me.email), schoolToday()]);
  // the joining forms asked for and not signed yet (ADR 0234): dates and counts only
  const FILTERS = { ...SHOW, joining: (f: Row) => f.kids.some((k) => JOINING.get(k.id) && !JOINING.get(k.id)!.signed_at) };
  const [open, lines] = await Promise.all([openExceptions(), familyList(q.q ?? "", next, plans, tickets, me.email)]);
  const all = lines.map((f) => standing(f, next, today));
  const show = q.show && (q.show in FILTERS || q.show === "record") ? (q.show as keyof typeof FILTERS | "record") : "";
  const count = (k: keyof typeof FILTERS) => all.filter(FILTERS[k]).length;
  const keepQ = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ q: q.q, show: show || undefined, class: q.cls, ...extra }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return p.size ? `${HERE}?${p}` : HERE;
  };

  const exceptionColumns: Column<Exception>[] = [
    {
      key: "child", label: "Child", keep: true, value: (e) => person(e.first, e.last),
      cell: (e) => <EntityLink kind="child" id={null}>{person(e.first, e.last)}</EntityLink>,
    },
    { key: "row", label: "In the file", width: "6rem", value: (e) => (e.sourceRow == null ? null : `row ${e.sourceRow}`) },
    {
      key: "family", label: "Family", keep: true, value: (e) => e.familyName,
      cell: (e) => (e.familyId ? <EntityLink kind="family" id={e.familyId}>{e.familyName ?? "Family"}</EntityLink> : null),
    },
    {
      key: "why", label: "Why", keep: true, width: "14rem", value: (e) => REASON[e.reason]?.[0] ?? e.reason,
      cell: (e) => (
        <span className="inline-flex items-center gap-[var(--space-1)]">
          {REASON[e.reason]?.[0] ?? e.reason}
          {REASON[e.reason] ? <Tip term={REASON[e.reason][0]}>{REASON[e.reason][1]}</Tip> : null}
        </span>
      ),
    },
    {
      key: "act", width: "26rem", label: "Dealt with?", keep: true, value: () => "Mark dealt with",
      cell: (e) => (
        <form action={markDealtWith} className="flex items-center gap-[var(--space-1)]">
          <input type="hidden" name="id" value={e.id} />
          <input type="hidden" name="q" value={q.q ?? ""} />
          <input name="note" aria-label="Note" required placeholder="The office's note" className="b-field min-w-0 flex-1" />
          <ActionButton kind="sign" small>Mark dealt with</ActionButton>
        </form>
      ),
    },
  ];

  const familyName = (f: FamilyLine) => f.name || f.parents[0]?.last || f.parents[0]?.first || "Family";
  // one line a family (ADR 0308): who they are, what they owe today and what waits for the office. Everything else is on the family's own page.
  const familyColumns: Column<Row>[] = [
    { key: "family", label: "Family", keep: true, width: "9rem", value: (f) => familyName(f), cell: (f) => <strong><EntityLink kind="family" id={f.id}>{familyName(f)}</EntityLink></strong> },
    {
      key: "children", label: "Children", keep: true, value: (f) => f.kids.length + f.only.length,
      cell: (f) => (
        <span className="fam-in">
          {f.kids.map((k) => (
            <span key={k.id} className="fam-kid">
              <EntityLink kind="child" id={k.id}>{k.first}</EntityLink>
              {k.ngc && k.ng ? <span title={[k.ng, k.nc].filter(Boolean).join(" ")}><GradeChip grade={k.ngc} label={k.ng} />{k.nc ? <span className="sr-only"> {k.nc}</span> : null}</span> : k.dayOnly ? <ServiceChip service="daycare" label="Daycare only" /> : null}
            </span>
          ))}
          {f.only.map((n) => <span key={n} className="fam-kid"><EntityLink kind="child" id={null}>{n}</EntityLink><ServiceChip service="daycare" label="Daycare only" /></span>)}
        </span>
      ),
    },
    {
      // the first name says who; phone, WhatsApp and email open on a hover or tap over it (Nimish 18 Dec). The phone search still finds them.
      key: "parents", label: "Parents", keep: true, width: "16.5rem", value: (f) => f.parents.map((p) => `${person(p.first, p.last)} ${p.phone ?? ""}`).join(" "),
      cell: (f) => (
        <span className="fam-in">
          {f.parents.map((p, i) => <ContactPeek key={i} name={(p.last && p.last !== familyName(f) ? person(p.first, p.last) : p.first) || "Parent"} relation={p.relation} phone={p.phone} email={p.email} />)}
        </span>
      ),
    },
    { key: "owes", label: "Owes now", keep: true, num: true, width: "8rem", value: (f) => f.late, cell: (f) => (f.late > 0 ? <strong>{rs(f.late)}</strong> : <span className="text-[var(--ink-faint)]">Nothing</span>) },
    { key: "days", label: "Late by", keep: true, width: "7rem", value: (f) => f.days, cell: (f) => (f.since ? <span className="whitespace-nowrap text-[var(--state-late)]" title={`Since ${dateWords(f.since)}`}>{f.days} {f.days === 1 ? "day" : "days"}</span> : null) },
    {
      key: "waits", label: "Waiting for the office", keep: true, width: "15rem", value: (f) => Object.values(f.tickets).reduce((t, n) => t + n, 0) + f.claims + f.missing.length || null,
      cell: (f) => {
        const asked = Object.values(f.tickets).reduce((t, n) => t + n, 0);
        return (
          <span className="fam-in">
            {asked ? <PlaceLink href={`${HERE}/${f.id}?tab=tickets`}><StatusChip state="waitingOnUs" words={asked === 1 ? "Ticket open" : `${asked} tickets open`} compact /></PlaceLink> : null}
            {f.claims ? <Link href="/fees/care?show=claims"><StatusChip state="toConfirm" words="Payment to check" compact /></Link> : null}
            {show === "joining" ? f.kids.map((k) => { const j = JOINING.get(k.id); return j && !j.signed_at ? <PlaceLink key={k.id} href={`${HERE}/${f.id}?tab=details`}><StatusChip state="waiting" words={`Form: ${j.parts_done} of ${j.parts_needed} filled`} compact /></PlaceLink> : null; }) : null}
            {f.missing.length ? <PlaceLink href={`${HERE}/${f.id}?tab=details`} title={f.missing.map((m) => (m.who ? `${m.who}: ${m.what}` : m.what)).join("; ")}><StatusChip state={MISSING} words={f.missing.length === 1 ? f.missing[0].what : `${f.missing.length} details missing`} compact /></PlaceLink> : null}
          </span>
        );
      },
    },
  ];
  // so a long list is read a class at a time
  const rank = (code: string | null) => (!code ? 99 : /^P/i.test(code) ? -1 : /^N/i.test(code) ? 0 : /^K(\d)/i.test(code) ? Number(code.slice(1)) : /^G(\d+)/i.test(code) ? 10 + Number(code.slice(1)) : 50);
  const eldest = (f: FamilyLine) => [...f.kids].sort((a, b) => rank(b.ngc) - rank(a.ngc))[0];
  // the eldest child's class is a filter tag with its count (Nimish 10 Dec: summaries are tags over ONE table, never group bars)
  const classOf = (f: FamilyLine) => eldest(f)?.ng ?? "No class";
  const classes = [...new Map(all.map((f) => [classOf(f), rank(eldest(f)?.ngc ?? null)])).entries()].sort((a, b) => a[1] - b[1]).map(([c]) => c);
  const cls = q.cls && classes.includes(q.cls) ? q.cls : "";
  const families = show && show !== "record" ? all.filter(FILTERS[show]) : all;
  // the longest late first, then whoever waits for the office, then by name
  const rows = (cls ? families.filter((f) => classOf(f) === cls) : families)
    .map((f, i) => ({ f, i }))
    .sort((a, b) => b.f.days - a.f.days || b.f.late - a.f.late || Number(!!(b.f.claims || Object.keys(b.f.tickets).length)) - Number(!!(a.f.claims || Object.keys(a.f.tickets).length)) || Number(b.f.missing.length > 0) - Number(a.f.missing.length > 0) || a.i - b.i)
    .map(({ f }) => f);
  const joining = count("joining");
  const care = count("care");
  const claims = count("claims");
  const missing = count("missing");
  const [roll, feesNow] = await Promise.all([schoolRoll(), feeRollNow()]);

  return (
    <Screen
      stage=""
      title="Families"
      purpose="Every family on one line: the children, what is owed today and what waits for the office. Press a family to open it."
    >
      {q.refused === "note" ? <Notice tone="terracotta" alert>A line is marked dealt with only with the office&rsquo;s note.</Notice> : null}
      <RollLine roll={roll} fees={feesNow ?? undefined} families={false} />
      <FilterBar
        action={HERE}
        filters={[]}
        keep={{}}
        segments={[{
          name: "show", label: "Show", value: show,
          all: { value: "", label: "All", count: all.length },
          options: [
            { value: "late", label: "Owe now", count: count("late"), state: count("late") ? "act" : undefined },
            { value: "tickets", label: "Ticket open", count: count("tickets"), state: count("tickets") ? "wait" : undefined },
            ...(claims || show === "claims" ? [{ value: "claims", label: "Payment to check", count: claims, state: "wait" as const }] : []),
            ...(missing || show === "missing" ? [{ value: "missing", label: "Detail missing", count: missing }] : []),
            ...(care || show === "care" ? [{ value: "care", label: "Daycare or clubs", count: care }] : []),
            ...(joining || show === "joining" ? [{ value: "joining", label: "Onboarding form to fill", count: joining }] : []),
            ...(open.length || show === "record" ? [{ value: "record", label: "Child not in record", count: open.length }] : []),
          ],
        }, {
          name: "class", label: "Class", value: cls, pick: true,
          all: { value: "", label: "Every class", count: families.length },
          options: classes.map((c) => ({ value: c, label: c, count: families.filter((f) => classOf(f) === c).length })),
        }]}
        search={{ name: "q", value: q.q, placeholder: "Name or phone" }}
      />
      {mayRemind && remind.size ? <Reminders families={all.filter((f) => remind.has(f.id))} close={keepQ({})} name={familyName} /> : null}
      {/* "Child not in record" shows the file's lines themselves (below), not the same children a second time as family rows */}
      {show === "record" && open.length ? null : <section aria-label="All families">
        {rows.length ? (
          <DataTable label="All families" columns={familyColumns} rows={rows} rowKey={(f) => f.id} wide tableClass="fam-table"
            select={{
              form: "families-chosen", name: "remind", value: (f) => f.id, label: (f) => familyName(f), noun: ["family", "families"],
              actions: (
                <>
                  {mayRemind ? <ActionButton kind="send" small formAction={HERE} formMethod="get">Fee reminders on WhatsApp</ActionButton> : null}
                  <PrintChosen />
                </>
              ),
            }} />
        ) : (
          <p className={`${MUTED} mt-2`}>Nobody matches.</p>
        )}
      </section>}
      {/* one list a view: the file's lines the record cannot place open from their tag (or a search), not under the families */}
      {open.length && (show === "record" || q.q) ? (
        <section aria-label="Not in the school record" className="mt-[var(--space-6)] grid gap-[var(--space-2)]">
          <h2 className="text-[length:var(--text-title-section)] font-semibold">Not in the school record <span className="text-[var(--ink-muted)]">{open.length}</span></h2>
          <p className={MUTED}>Children the school&rsquo;s file lists but the record cannot place yet. The ⓘ says what each reason means; mark it dealt with, with a note, when done.</p>
          <DataTable label="Not in the school record" columns={exceptionColumns} rows={open} rowKey={(e) => e.id} limit={Math.max(1, open.length)} more={{ page: 1, href: () => HERE }} wide />
        </section>
      ) : null}
    </Screen>
  );
}
