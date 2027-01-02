import { redirect } from "next/navigation";
import { RollLine } from "@/components/roll-line";
import { feeRollNow, schoolRoll } from "@/lib/roll";
import { myRights, requireRight } from "@/lib/rights";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { parseOpen } from "@/components/detail-panel";
import { FilterBar } from "@/components/filter-bar";
import { EntityLink } from "@/components/entity-link";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { GradeChip } from "@/components/grade-chip";
import { ServiceChip } from "@/components/service-chip";
import { rs } from "@/app/(app)/fees/data";
import { ActionAnchor, ActionButton, ActionLink } from "@/components/ui/action";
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
import { KeepRun } from "./next-family";
import { bookingWords, waitsOf, type Kind, type Wait } from "./waits";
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
/** What the record lacks, and whose. */
type Missing = { what: string; who?: string | null };
/** How a family stands today: what is late and since when, what waits with it (as Open now on its page), and what its record lacks. */
type Row = FamilyLine & { late: number; since: string | null; days: number; waits: Wait[]; missing: Missing[] };
const DAY = 86_400_000;
const standing = (f: FamilyLine, next: Next | null, today: string, waits: Wait[]): Row => {
  const owing = Object.values(f.money).filter((m) => m.balance > 0 && m.late > 0);
  const since = owing.map((m) => m.lateSince).filter((d) => d !== null).sort()[0] ?? null;
  return {
    ...f,
    waits,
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
// the tags over the list: what waits, by kind, in the order a family's own page has it
const KINDS: Record<string, readonly Kind[]> = { claims: ["claim", "cheque", "check"], late: ["late"], receipts: ["receipt"], book: ["book"], tickets: ["ask"], joining: ["form"] };
const ORDER: readonly Kind[] = ["claim", "receipt", "cheque", "check", "late", "invoice", "book", "ask", "form"];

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
  const [rights, next, plans, forms, tickets, today] = await Promise.all([myRights(), nextYear(), feePlans(), formStatus(), openTickets(me.email), schoolToday()]);
  const [open, lines] = await Promise.all([openExceptions(), familyList(q.q ?? "", next, plans, tickets, me.email)]);
  const [waits, month] = await Promise.all([waitsOf(lines, { me: me.email, rights, today, forms }), bookingWords()]);
  const all = lines.map((f) => standing(f, next, today, waits.get(f.id) ?? []));
  const asked = q.show === "record" ? "missing" : q.show; // the address of the old "Child not in record" tag
  const show = asked && (asked in KINDS || asked === "missing") ? asked : "";
  const has = (f: Row, tag: string) => (tag === "missing" ? f.missing.length > 0 : f.waits.some((w) => KINDS[tag].includes(w.kind)));
  const count = (tag: string) => all.filter((f) => has(f, tag)).length;
  /** What a row says first: the tag's own kind while one is on, else what its page puts first. */
  const lead = (f: Row): Wait | undefined => f.waits.find((w) => show && KINDS[show]?.includes(w.kind)) ?? f.waits[0];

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
    { key: "family", label: "Family", keep: true, width: "8rem", value: (f) => familyName(f), cell: (f) => <strong><EntityLink kind="family" id={f.id}>{familyName(f)}</EntityLink></strong> },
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
      key: "parents", label: "Parents", keep: true, width: "17rem", value: (f) => f.parents.map((p) => `${person(p.first, p.last)} ${p.phone ?? ""}`).join(" "),
      cell: (f) => (
        <span className="fam-in">
          {f.parents.map((p, i) => <ContactPeek key={i} name={(p.last && p.last !== familyName(f) ? person(p.first, p.last) : p.first) || "Parent"} relation={p.relation} phone={p.phone} email={p.email} />)}
        </span>
      ),
    },
    {
      // what its page has under Open now, the first in words and how many more; a family with nothing open says only what its record lacks
      key: "open", label: "Open now", keep: true, width: "12rem", value: (f) => f.waits.length || null,
      cell: (f) => {
        const w = lead(f);
        const lacks = f.missing.map((m) => (m.who ? `${m.what}, ${m.who}` : m.what));
        const words = show === "missing" || !w ? lacks : [w.words, ...f.waits.filter((x) => x !== w).map((x) => x.words)];
        if (!words.length) return <span className="text-[var(--ink-faint)]">Nothing</span>;
        return <span title={words.length > 1 ? words.join("; ") : undefined} className={w && show !== "missing" ? undefined : "text-[var(--ink-muted)]"}>{words[0]}{words.length > 1 ? <> <span className={`${MUTED} whitespace-nowrap`}>+{words.length - 1}</span></> : null}</span>;
      },
    },
    { key: "pay", label: "To pay now", keep: true, num: true, width: "6.5rem", value: (f) => f.late || null, cell: (f) => (f.late > 0 ? <strong>{rs(f.late)}</strong> : null) },
    { key: "days", label: "Late by", keep: true, num: true, width: "5.5rem", value: (f) => f.days || null, cell: (f) => (f.since && f.days ? <span className="whitespace-nowrap text-[var(--state-late)]" title={`Since ${dateWords(f.since)}`}>{f.days} {f.days === 1 ? "day" : "days"}</span> : null) },
    {
      // one press: a parent's WhatsApp opens with the words written, and the office sends it there; what has to be looked at first opens the family's page
      key: "step", label: "Next step", keep: true, width: "10.5rem", value: (f) => lead(f)?.next.say ?? null,
      cell: (f) => {
        const go = show === "missing" ? undefined : lead(f)?.next;
        if (!go) return null;
        const words = `${go.say}, ${familyName(f)} family`;
        return go.chat ? <ActionAnchor kind={go.act} icon="whatsapp" small href={go.href} target="_blank" rel="noopener" aria-label={words}>{go.say}</ActionAnchor> : <ActionLink kind={go.act} small href={go.href} aria-label={words}>{go.say}</ActionLink>;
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
  const families = show ? all.filter((f) => has(f, show)) : all;
  // as a family's page orders what waits: a payment to check first, then what is late (the longest first), then the rest, then by name
  const rank1 = (f: Row) => { const w = lead(f); return w ? ORDER.indexOf(w.kind) : ORDER.length + (f.missing.length ? 0 : 1); };
  const rows = (cls ? families.filter((f) => classOf(f) === cls) : families)
    .map((f, i) => ({ f, i }))
    .sort((a, b) => rank1(a.f) - rank1(b.f) || b.f.days - a.f.days || b.f.late - a.f.late || a.i - b.i)
    .map(({ f }) => f);
  const tags = [
    { value: "claims", label: "Payment to check", state: "act" as const },
    { value: "late", label: "Late", state: "act" as const },
    { value: "receipts", label: "Receipt to send", state: "wait" as const },
    { value: "book", label: `${month} not booked`, state: "wait" as const },
    { value: "tickets", label: "Ticket open", state: "wait" as const },
    { value: "joining", label: "Form not back", state: "wait" as const },
    { value: "missing", label: "Detail missing", state: undefined },
  ].map((t) => ({ ...t, count: count(t.value) }));
  const said = [tags.find((t) => t.value === show)?.label, cls, q.q ? `“${q.q}”` : ""].filter(Boolean).join(", ");
  const [roll, feesNow] = await Promise.all([schoolRoll(), feeRollNow()]);

  return (
    <Screen
      stage=""
      title="Families"
      purpose="Every family on one line: what is open now and its next step. Press a family to open it."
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
            // a tag with nothing under it is not there
            ...tags.filter((t) => t.count || t.value === show),
          ],
        }, {
          name: "class", label: "Class", value: cls, pick: true,
          all: { value: "", label: "Every class", count: families.length },
          options: classes.map((c) => ({ value: c, label: c, count: families.filter((f) => classOf(f) === c).length })),
        }]}
        search={{ name: "q", value: q.q, placeholder: "Name or phone" }}
      />
      <KeepRun said={said} ids={rows.map((f) => f.id)} />
      <section aria-label="All families">
        {rows.length ? <DataTable label="All families" columns={familyColumns} rows={rows} rowKey={(f) => f.id} wide tableClass="fam-table" /> : <p className={`${MUTED} mt-2`}>Nobody matches.</p>}
      </section>
      {/* the file's lines the record cannot place, under the families whose record lacks something (or a search) */}
      {open.length && (show === "missing" || q.q) ? (
        <section aria-label="Not in the school record" className="mt-[var(--space-6)] grid gap-[var(--space-2)]">
          <h2 className="text-[length:var(--text-title-section)] font-semibold">Not in the school record <span className="text-[var(--ink-muted)]">{open.length}</span></h2>
          <p className={MUTED}>Children the school&rsquo;s file lists but the record cannot place yet. The ⓘ says what each reason means; mark it dealt with, with a note, when done.</p>
          <DataTable label="Not in the school record" columns={exceptionColumns} rows={open} rowKey={(e) => e.id} limit={Math.max(1, open.length)} more={{ page: 1, href: () => HERE }} wide />
        </section>
      ) : null}
    </Screen>
  );
}
