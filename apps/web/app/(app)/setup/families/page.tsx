import { RollLine } from "@/components/roll-line";
import { feeRollNow, schoolRoll } from "@/lib/roll";
import { myRights, requireRight } from "@/lib/rights";
import { Screen } from "@/components/app-frame";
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
import { ServiceChip, TicketChip, type TicketKind } from "@/components/service-chip";
import { StatusChip } from "@/components/status-chip";
import { rs } from "@/app/(app)/fees/data";
import { ActionButton, ActionLink } from "@/components/ui/action";
import { PrintChosen } from "@/components/print-chosen";
import { Tip } from "@/components/tip";
import { ContactPeek } from "@/components/contact-peek";
import { requireStaff } from "@/lib/auth";
import { formStatus } from "@/lib/joining-form";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import "./families.css";
import { markDealtWith } from "./actions";
import { JoiningCell } from "./joining-cell";
import { FamilyView, readFamily } from "./[id]/family-view";
import { familyList, familyStats, feePlans, nextYear, openExceptions, openTickets, type Exception, type FamilyLine, type Money, type Plan } from "./data";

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
const words = (grade: string | null, campus: string | null) => [grade, campus].filter(Boolean).join(" ");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-10-10" as "10-Oct". */
const dayMon = (iso: string) => `${iso.slice(8, 10)}-${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
/** A grade on its stage colour, then its campus in faint words; a space between them (a row reads "K1 Neev"). */
// The chip shows the grade's code (PG, N, K1, G3) in its stage colour; the name ("Grade 3") is read out and in the title. 18 Dec: with
// full names the two class columns took 256px and the table ran past its card with the menu open.
const Class = ({ code, grade, campus, same }: { code: string; grade: string; campus: string | null; same?: boolean }) => (
  <span className="fam-class" title={campus ? `${grade} ${campus}` : grade}>
    <span aria-hidden="true"><GradeChip grade={code} label={code} /></span>
    <span className="sr-only">{grade}</span>
    {campus ? <>{" "}<span className={same ? "sr-only" : "fam-camp"}>{campus}</span></> : null}
  </span>
);
/** ₹ 1.83 cr, ₹ 4.50 L, ₹ 12,345: the stat strip's short money. */
const short = (n: number) => (n >= 1e7 ? `₹ ${(n / 1e7).toFixed(2)} cr` : n >= 1e5 ? `₹ ${(n / 1e5).toFixed(2)} L` : `₹ ${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`);
/** The daycare-only children of a family with no daycare booked this month (the record's, then the names it still lacks). */
const unbooked = (f: FamilyLine) => {
  const booked = new Set(f.daycare.map((d) => d.first.trim().toLowerCase()));
  return [...f.kids.filter((k) => k.dayOnly).map((k) => k.first ?? ""), ...f.only].filter((n) => n && !booked.has(n.trim().toLowerCase()));
};
const SHOW = {
  due: (f: FamilyLine) => Object.values(f.money).some((m) => m.balance > 0),
  care: (f: FamilyLine) => f.daycare.length > 0 || f.clubs.length > 0 || unbooked(f).length > 0,
  tickets: (f: FamilyLine) => Object.keys(f.tickets).length > 0,
  record: (f: FamilyLine) => f.only.length > 0,
} as const;

// Families (SO-families, ADR 0187): one table of every family. Office only: the 'families' right.
export default async function FamiliesPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Families" />;
  if (!(await requireRight("families"))) return <NotYours what="Families" right />;
  const raw = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const q = { q: one(raw.q), show: one(raw.show), cls: one(raw.class), all: one(raw.all), open: one(raw.open), refused: one(raw.refused) };
  // the families ticked for fee reminders (?remind=<id>&remind=<id>): a list of WhatsApp chats the office opens one by one
  const remind = new Set([raw.remind ?? []].flat());
  const mayRemind = (await myRights()).includes("fees");
  const [next, plans] = await Promise.all([nextYear(), feePlans()]);
  // the joining forms asked for (ADR 0234): dates and counts only
  const JOINING = await formStatus();
  const FILTERS = { ...SHOW, joining: (f: FamilyLine) => f.kids.some((k) => JOINING.get(k.id) && !JOINING.get(k.id)!.signed_at) };
  const tickets = await openTickets(me.email);
  const [open, stats, all] = await Promise.all([openExceptions(), familyStats(plans, tickets), familyList(q.q ?? "", next, plans, tickets, me.email)]);
  const show = q.show && q.show in FILTERS ? (q.show as keyof typeof FILTERS) : "";
  const families = show ? all.filter(FILTERS[show]) : all;
  const count = (k: keyof typeof FILTERS) => all.filter(FILTERS[k]).length;
  // a family opens over the list (?open=family:<id>): its children corrected and its parents seen without leaving the page
  const opened = parseOpen(q.open);
  const shown = opened?.kind === "family" ? await readFamily(opened.id, me.email) : null;
  const keepQ = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ q: q.q, show: show || undefined, class: q.cls, all: q.all, ...extra }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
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
      cell: (e) => (e.familyId ? <Link href={keepQ({ open: `family:${e.familyId}` })} data-open-key={`family:${e.familyId}`}><EntityLink kind="family" id={e.familyId} inside>{e.familyName ?? "Family"}</EntityLink></Link> : null),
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

  // a fee year is one column, the year in its head: what is paid with its bar under it, then what is left (red when late; the
  // whole bill and the late date sit in the bar's label and the line's title, so two years fit beside each other at 1440)
  const feeCells = (p: Plan): Column<FamilyLine>[] => [
    {
      key: `fees-${p.id}`, label: `${p.label} fees`, keep: true, num: true, width: "10rem",
      tone: (f) => { const m: Money | undefined = f.money[p.id]; return !m ? undefined : m.balance > 0 && m.late > 0 ? "act" : undefined; },
      value: (f) => (f.money[p.id] ? f.money[p.id].balance : null),
      cell: (f) => {
        const m: Money | undefined = f.money[p.id];
        if (!m) return <div className={`${MUTED} fam-ln`}>no fees</div>;
        // what is paid with its bar right under it (the percent is in its title: one line less a row), then what is left (late in red, else what is still to come)
        return (
          <div className="fam-money">
            <ShareBar band share={m.owed > 0 ? (m.paid / m.owed) * 100 : 0} rest={m.balance > 0 && m.late > 0 ? "act" : "quiet"} label={`${rs(m.paid)} of ${rs(m.owed)} paid`}>
              {/* Nimish 21 Dec: "₹44,500 paid" over a short bar did not say of what; the line now says paid OF the year's bill */}
              <span className="fam-paid" title={`${rs(m.paid)} of ${rs(m.owed)} paid (${m.owed > 0 ? Math.round((m.paid / m.owed) * 100) : 0}%)`}>
                <strong className="num">{rs(m.paid)}</strong>{m.balance > 0 ? <span className={MUTED}> of {rs(m.owed)}</span> : <span className={MUTED}> paid</span>}
              </span>
            </ShareBar>
            {m.balance <= 0 ? (
              <div className="fam-ln fam-ok">paid up</div>
            ) : m.late > 0 ? (
              // two lines a year (18 Dec): what is late is the line; what is still to come is in the bar's grey, the title and read out
              <div
                className="fam-ln fam-late"
                title={[m.lateSince ? `Late since ${dayMon(m.lateSince)}` : "", m.balance > m.late ? `${rs(m.balance - m.late)} more to come` : ""].filter(Boolean).join("; ") || undefined}
              >
                <span className="num">{rs(Math.min(m.late, m.balance))}</span> late
                {m.balance > m.late ? <span className="sr-only">, {rs(m.balance - m.late)} to come</span> : null}
              </div>
            ) : (
              <div className={`${MUTED} fam-ln`}>
                <span className="num">{rs(m.balance)}</span> to come
              </div>
            )}
          </div>
        );
      },
    },
  ];
  const familyName = (f: FamilyLine) => f.name || f.parents[0]?.last || f.parents[0]?.first || "Family";
  const familyColumns: Column<FamilyLine>[] = [
    {
      key: "family", label: "Family", keep: true, width: "6rem",
      value: (f) => familyName(f),
      cell: (f) => (
        <div className="fam-lines">
          <PlaceLink className="fam-name fam-wrap" href={keepQ({ open: `family:${f.id}` })} data-open-key={`family:${f.id}`}><EntityLink kind="family" id={f.id} inside>{familyName(f)}</EntityLink></PlaceLink>
        </div>
      ),
    },
    {
      // one parent a line: the name (with how they are related); phone, WhatsApp and email open on a hover or tap over the name
      // (Nimish 18 Dec), so a family's row is as tall as its children, not its phone numbers. The phone search still finds them.
      key: "parents", label: "Parents", keep: true, width: "10rem",
      value: (f) => f.parents.map((p) => `${person(p.first, p.last)} ${p.phone ?? ""}`).join(" "),
      cell: (f) => (
        <div className="fam-lines">
          {f.parents.map((p, i) => (
            <div key={i} className="fam-ln">
              <ContactPeek name={(p.last && p.last !== familyName(f) ? person(p.first, p.last) : p.first) || "Parent"} relation={p.relation} phone={p.phone} email={p.email} />
            </div>
          ))}
        </div>
      ),
    },
    {
      // each child is a line of its own, and Class now and Next year draw the same lines at the same height, so a child reads across
      key: "child", label: "Child", keep: true, width: "6rem",
      value: (f) => f.kids.length + f.only.length,
      cell: (f) => (
        <div className="fam-lines">
          {f.kids.map((k, i) => <div key={i} className="fam-ln"><strong><EntityLink kind="child" id={k.id}>{k.first}</EntityLink></strong></div>)}
          {f.only.map((n, i) => <div key={`o${i}`} className="fam-ln"><strong><EntityLink kind="child" id={null}>{n}</EntityLink></strong></div>)}
        </div>
      ),
    },
    {
      key: "now", label: "Class now", keep: true, width: "8rem",
      value: (f) => f.kids.map((k) => words(k.ng, k.nc)).join(" "),
      cell: (f) => (
        <div className="fam-lines">
          {f.kids.map((k, i) => <div key={i} className="fam-ln">{k.ng && k.ngc ? <Class code={k.ngc} grade={k.ng} campus={k.nc} /> : k.dayOnly ? <ServiceChip service="daycare" label="Daycare only" /> : <span className="fam-faint">—</span>}</div>)}
          {f.only.map((_, i) => <div key={`o${i}`} className="fam-ln"><ServiceChip service="daycare" label="Daycare only" /></div>)}
        </div>
      ),
    },
    {
      key: "next", label: "Next year", width: "6.5rem",
      value: (f) => f.kids.map((k) => words(k.xg, k.xc)).join(" "),
      cell: (f) => (
        <div className="fam-lines">
          {f.kids.map((k, i) => (
            <div key={i} className="fam-ln">
              {k.xg && k.xgc ? (
                <>
                  {/* the campus once: next year names it only when it changes (a screen reader still hears it) */}
                  <Class code={k.xgc} grade={k.xg} campus={k.xc} same={k.xc === k.nc} />
                  {k.xs === "office" ? <span className="fam-faint" title="Set by the office">· office</span> : null}
                </>
              ) : k.xd ? (
                <ServiceChip service="daycare" label="Daycare" />
              ) : k.dayOnly ? (
                <span className="fam-faint">—</span>
              ) : (
                // Nimish 21 Dec: a warning chip saying "set" read as "it is set"; it says what is true, and the link says what to do
                <PlaceLink href={keepQ({ open: `family:${f.id}` })} data-open-key={`family:${f.id}`} aria-label={`Set next year for ${k.first ?? "this child"}`}>
                  <StatusChip state="toCheck" words="not set" compact />
                </PlaceLink>
              )}
            </div>
          ))}
          {f.only.map((_, i) => <div key={`o${i}`} className="fam-ln"><span className="fam-faint">not in record</span></div>)}
        </div>
      ),
    },
    {
      // the joining form (ADR 0234): per child, signed, how far, or not asked yet; the office opens the parent's WhatsApp with the link
      key: "joining", label: "Onboarding form", width: "8.5rem",
      // never an empty column: a family with no form asked yet still has its Send (sorting reads the signed count first)
      value: (f) => `${f.kids.filter((k) => JOINING.get(k.id)?.signed_at).length} of ${f.kids.length}`,
      cell: (f) => <JoiningCell f={f} joining={JOINING} here={HERE} dayMon={dayMon} />,
    },
    ...plans.flatMap(feeCells),
    {
      key: "care", label: "Daycare · tickets", width: "8rem",
      value: (f) => f.daycare.length + unbooked(f).length + f.clubs.length + Object.keys(f.tickets).length,
      cell: (f) =>
        f.daycare.length || unbooked(f).length || f.clubs.length || Object.keys(f.tickets).length ? (
          <span className="fam-chips">
            {f.daycare.map((d, i) => <ServiceChip key={`d${i}`} service="daycare" label={`${d.first} ${d.hours} h`} />)}
            {unbooked(f).length ? <span className="fam-faint whitespace-nowrap" title={`Daycare only, with no daycare booked this month: ${unbooked(f).join(", ")}`}>none booked</span> : null}
            {[...new Set(f.clubs)].map((c) => <ServiceChip key={c} service="club" label={c} />)}
            {Object.entries(f.tickets).map(([k, n]) => (
              <span key={k} className="fam-ticket">{n} <TicketChip kind={k as TicketKind} /></span>
            ))}
          </span>
        ) : null,
    },
  ];
  // so a long list is read a class at a time
  const toFix = (f: FamilyLine) => f.kids.some((k) => !k.dayOnly && !(k.xg && k.xgc));
  const rank = (code: string | null) => (!code ? 99 : /^P/i.test(code) ? -1 : /^N/i.test(code) ? 0 : /^K(\d)/i.test(code) ? Number(code.slice(1)) : /^G(\d+)/i.test(code) ? 10 + Number(code.slice(1)) : 50);
  const eldest = (f: FamilyLine) => [...f.kids].sort((a, b) => rank(b.ngc) - rank(a.ngc))[0];
  // the eldest child's class is a filter tag with its count (Nimish 10 Dec: summaries are tags over ONE table, never group bars)
  const classOf = (f: FamilyLine) => eldest(f)?.ng ?? "No class";
  const classes = [...new Map(all.map((f) => [classOf(f), rank(eldest(f)?.ngc ?? null)])).entries()].sort((a, b) => a[1] - b[1]).map(([c]) => c);
  const cls = q.cls && classes.includes(q.cls) ? q.cls : "";
  // what needs the office first (a child with no place next year), then by the eldest child's class
  const rows = (cls ? families.filter((f) => classOf(f) === cls) : families)
    .map((f, i) => ({ f, i }))
    .sort((a, b) => Number(toFix(b.f)) - Number(toFix(a.f)) || rank(eldest(a.f)?.ngc ?? null) - rank(eldest(b.f)?.ngc ?? null) || a.i - b.i)
    .map(({ f }) => f);
  // ten rows, then the rest one press away: the page stays within its 2.5 screens and never opens on an empty table
  const FIRST = 10;
  const shownRows = q.all || q.q ? rows : rows.slice(0, FIRST);
  // the older year's balance rides on its tag (the stat strip is gone: summaries are the tags' counts)
  const older = stats.plans.length > 1 ? stats.plans[0] : undefined;
  const [roll, feesNow] = await Promise.all([schoolRoll(), feeRollNow()]);

  return (
    <Screen
      stage="Families"
      title="Families"
      purpose="Every family on one page: children, both years' fees, daycare, tickets and phones."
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
            lead: <FamilyView id={opened.id} family={shown.family} next={shown.next} tab={one(raw.tab)} me={me.email} />,
            tabs: [],
          }}
        />
      ) : null}
      {q.refused === "note" ? <Notice tone="terracotta" alert>A line is marked dealt with only with the office&rsquo;s note.</Notice> : null}
      <RollLine roll={roll} fees={feesNow ?? undefined} families={false} />
      <FilterBar
        action={HERE}
        filters={[]}
        keep={{}}
        segments={[{
          name: "show", label: "Show", value: show,
          all: { value: "", label: `All · ${roll.children} children`, count: all.length },
          options: [
            { value: "due", label: older ? `Balance due · ${short(older.balance)}` : "Balance due", count: count("due"), state: older && older.balance > 0 ? "act" : undefined },
            { value: "care", label: "Daycare or clubs", count: count("care") },
            { value: "tickets", label: "Open tickets", count: count("tickets"), state: count("tickets") ? "wait" : undefined },
            { value: "record", label: "Child not in record", count: Math.max(count("record"), open.length) },
            { value: "joining", label: "Onboarding form to fill", count: count("joining"), state: count("joining") ? "wait" : undefined },
          ],
        }, {
          name: "class", label: "Eldest child's class", value: cls,
          all: { value: "", label: "Every class", count: families.length },
          options: classes.map((c) => ({ value: c, label: c, count: families.filter((f) => classOf(f) === c).length })),
        }]}
        search={{ name: "q", value: q.q, placeholder: "Find a parent, child or phone", wide: true }}
      />
      {mayRemind && remind.size ? <Reminders families={all.filter((f) => remind.has(f.id))} plans={plans} close={keepQ({})} name={familyName} /> : null}
      {/* "Child not in record" shows the file's lines themselves (below), not the same children a second time as family rows */}
      {show === "record" && open.length ? null : <section aria-label="All families" className="grid gap-[var(--space-2)]">
        <h2 className="text-[length:var(--text-title-section)] font-semibold">All families <span className="text-[var(--ink-muted)]">{rows.length}</span></h2>
        <p className={MUTED}>Fees: paid of the year&rsquo;s bill. The bar fills as it is paid (green from 75%, amber from 50%, red under 50%); the line under it is what is late, or still to come.</p>
        {rows.length ? (
          <DataTable label="All families" columns={familyColumns} rows={shownRows} rowKey={(f) => f.id} selected={(f) => opened?.id === f.id} limit={Math.max(1, shownRows.length)} more={{ page: 1, href: () => HERE }} wide tableClass="words fam-table"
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
        {rows.length > shownRows.length ? (
          <p className={MUTED}>
            {rows.length - shownRows.length} more families · <PlaceLink href={keepQ({ all: "1" })} data-show-all>Show all {rows.length}</PlaceLink>
          </p>
        ) : null}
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

/** The fee-reminder list for the ticked families: one WhatsApp chat each, opened by the office and sent by hand (nothing is sent
 *  from here; /fees/<family>/whatsapp asks the engine for the reminder and opens the parent's chat). A family with nothing due says so. */
function Reminders({ families, plans, close, name }: { families: FamilyLine[]; plans: Plan[]; close: string; name: (f: FamilyLine) => string }) {
  const due = (f: FamilyLine) => plans.reduce((t, p) => t + Math.max(0, f.money[p.id]?.balance ?? 0), 0);
  const cols: Column<FamilyLine>[] = [
    { key: "family", label: "Family", value: (f) => name(f), cell: (f) => <EntityLink kind="family" id={f.id}>{name(f)}</EntityLink> },
    { key: "parent", label: "Goes to", value: (f) => person(f.parents[0]?.first ?? null, f.parents[0]?.last ?? null) },
    { key: "due", label: "Due now", num: true, lead: true, width: "9rem", value: (f) => due(f), cell: (f) => (due(f) > 0 ? rs(due(f)) : <span className="fam-ok">paid up</span>) },
    {
      key: "open", label: "WhatsApp", keep: true, width: "13rem", value: (f) => f.id,
      cell: (f) => (due(f) > 0 ? <ActionLink kind="send" small href={`/fees/${f.id}/whatsapp`} target="_blank" rel="noopener">Open the chat</ActionLink> : <span className="fam-faint">nothing to send</span>),
    },
  ];
  return (
    <section aria-label="Fee reminders to send" className="grid gap-[var(--space-2)]">
      <h2 className="text-[length:var(--text-title-section)] font-semibold">
        Fee reminders to send <span className="text-[var(--ink-muted)]">{families.filter((f) => due(f) > 0).length}</span>
      </h2>
      <p className={MUTED}>
        Each opens the parent&rsquo;s WhatsApp chat with the reminder written in; you press send there. Nothing is sent from this page. <Link href={close}>Close the list</Link>
      </p>
      <DataTable label="Fee reminders to send" columns={cols} rows={families} rowKey={(f) => f.id} limit={Math.max(1, families.length)} more={{ page: 1, href: () => HERE }} />
    </section>
  );
}
