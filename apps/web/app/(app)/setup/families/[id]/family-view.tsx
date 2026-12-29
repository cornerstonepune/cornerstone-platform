import { Suspense } from "react";
import { Avatar } from "@/components/avatar";
import { PanelTabs } from "@/components/detail-panel-client";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { Section } from "@/components/section";
import { ServiceChip, TicketChip, type TicketKind } from "@/components/service-chip";
import { ShareBar, shareTone } from "@/components/share-bar";
import { ActionAnchor, ActionLink } from "@/components/ui/action";
import { rs } from "@/app/(app)/fees/data";
import { FamilyCharges, FamilyPayments, RecordHere, RemindHere } from "@/app/(app)/fees/family-pay";
import { nextMonth } from "@/app/(app)/fees/care/data";
import { inviteCard } from "@/app/(app)/fees/care/tell";
import { TellButton } from "@/app/(app)/fees/care/tell-button";
import { SERVICE_WORDS, type FeeService } from "@/lib/fee-services";
import { formStatus } from "@/lib/joining-form";
import { myRights } from "@/lib/rights";
import { schoolToday } from "@/lib/school-clock";
import { FamilyMessages } from "../../../messages/family-log";
import { EntityLink } from "@/components/entity-link";
import { DataTable } from "@/components/data-table";
import { StatusChip } from "@/components/status-chip";
import type { Column } from "@/lib/ux-rules";
import { studentNo } from "@/lib/numbers";
import { dateWords } from "@/lib/week";
import { choices, familyList, feePlans, nextYear, oneFamily, openQuestions, type Question, type Child, type Money, type Parent, type Plan } from "../data";
import { seeAsParent } from "./actions";
import { AddBirthday } from "./add-birthday";
import { Correct } from "./correct";
import { liveLinks } from "@/lib/page-link";
import { SignInLink } from "./sign-in-link";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
// the grade's name comes from the `grade` table (data.ts), never written here
const programme = (grade: string | null, campus: string | null, daycare: boolean) => [grade, campus, daycare ? "daycare" : null].filter(Boolean).join(" · ");

export type FamilyRead = NonNullable<Awaited<ReturnType<typeof oneFamily>>>;

/** One family, read for the office: none when the id is not a family this person may see. */
export async function readFamily(id: string, email: string) {
  const next = await nextYear();
  const family = UUID.test(id) ? await oneFamily(id, next, email) : null;
  return family ? { family, next } : null;
}

/** One family, in four tabs (console by role B4, ADR 0266): Family (children and parents), Fees (both years, paid of the bill),
 *  Onboarding and care (the form, daycare, clubs) and Messages (parent questions waiting, what the school sent). The family page's body,
 *  and the Families page's window. `tab`: the tab the address names. */
export async function FamilyView({ id, family, next, tab, me, refused }: { id: string; family: FamilyRead; next: Awaited<ReturnType<typeof nextYear>>; tab?: string; me: string; refused?: string }) {
  const [options, plans, joining, rights, asked] = await Promise.all([choices(), feePlans(), formStatus(), myRights(), openQuestions(id, me)]);
  // the same line as the family's row on Families: money, daycare and clubs, read once
  const [line] = await familyList("", next, plans, [], me, id);
  const live = new Set((await liveLinks(id)).map((l) => l.parent));
  // the parent's daycare and clubs message in one press, while next month's booking is open (ADR 0280)
  const month = rights.includes("care") ? await nextMonth() : null;
  const card = month ? await inviteCard(month) : null;
  const today = await schoolToday();
  const booking = card && today >= card.opens && today <= card.closes ? month : null;
  const money = rights.includes("fees");
  const label = next?.label ?? "Next year";
  const placed = family.children.filter((c) => c.xg || c.xd).length;
  const toFix = family.children.length - placed;
  const kids = (n: number) => `${n} ${n === 1 ? "child" : "children"}`;
  const takeaway = `${kids(family.children.length)}. ${toFix ? `${label}'s class is not set for ${toFix === family.children.length ? (toFix === 1 ? "this child" : "any of them") : kids(toFix)}.` : `${label}'s class is set for ${family.children.length === 1 ? "this child" : "each"}.`}`;
  const phones = family.parents.filter((p) => p.phone).length;

  const childColumns: Column<Child>[] = [
    {
      key: "child", label: "Child", keep: true, value: (c) => `${c.first} ${c.last}`,
      cell: (c) => (
        <span className="flex items-center gap-[var(--space-2)]">
          <Avatar name={`${c.first} ${c.last}`} />
          <EntityLink kind="child" id={c.id}>{c.first} {c.last}</EntityLink>
        </span>
      ),
    },
    { key: "no", label: "No.", width: "5rem", value: (c) => studentNo(c.no) },
    { key: "now", label: "This year", keep: true, width: "9rem", value: (c) => programme(c.ng, c.nc, c.nd) || "—" },
    {
      key: "born",
      label: "Birthday",
      keep: true,
      width: "9rem",
      value: (c) => (c.born ? "on record" : "missing"),
      cell: (c) => (c.born ? <StatusChip state="done" words="on record" compact /> : <AddBirthday child={c.id} first={c.first} />),
    },
    {
      key: "joined",
      label: "Joined",
      keep: true,
      width: "10rem",
      // a child here before the record began has no date: the intake word alone says so
      value: (c) => [c.joinedOn ? dateWords(c.joinedOn) : null, c.intake].filter(Boolean).join(" "),
      cell: (c) => (
        <>
          {c.joinedOn ? `${dateWords(c.joinedOn)} ` : null}
          {c.intake ? <StatusChip state="spot" words={c.intake} compact /> : null}
        </>
      ),
    },
    {
      key: "next",
      label: label,
      keep: true,
      value: (c) => programme(c.xg, c.xc, c.xd),
      cell: (c) =>
        c.xg ? (
          <>
            {programme(c.xg, c.xc, c.xd)}{" "}
            {c.xs === "office" ? <StatusChip state="approved" words={`set by office “${c.xnote}”`} compact wrap /> : <StatusChip state="spot" words="proposed by the rule" compact wrap />}{" "}
            <Correct child={c.id} gradeCode={c.xgCode} campusId={c.xcId} daycare={c.xd} options={options} />
          </>
        ) : c.xd ? (
          <ServiceChip service="daycare" label={programme(null, c.xc, true) || "daycare"} />
        ) : (
          <StatusChip state="toCheck" words="not set yet" compact />
        ),
    },
  ];
  const parentColumns: Column<Parent>[] = [
    { key: "parent", label: "Parent", keep: true, value: (p) => `${p.first} ${p.last}`.trim(),
      cell: (p) => (
        <>
          <EntityLink kind="family" id={id}>{`${p.first} ${p.last}`.trim()}</EntityLink>
          {p.relation ? <span className={`${MUTED} ml-[var(--space-1)]`}>{p.relation}</span> : null}
        </>
      ) },
    { key: "phone", label: "Phone", keep: true, width: "13rem", value: (p) => p.phone ?? "—",
      cell: (p) => (p.phone ? (
        <span className="flex flex-wrap items-center gap-x-[var(--space-3)] gap-y-[var(--space-1)]">
          <span className="num whitespace-nowrap">{p.phone}</span>
          <ActionAnchor kind="send" icon="whatsapp" small href={`/setup/families/whatsapp/${p.id}`} target="_blank" rel="noopener">WhatsApp {p.first}</ActionAnchor>
        </span>
      ) : "—") },
    { key: "email", label: "Email", keep: true, value: (p) => p.email ?? "—" },
    {
      key: "messages",
      label: "WhatsApp OK",
      keep: true,
      width: "8.5rem",
      value: (p) => (p.consent ? "yes" : "not asked yet"),
      cell: (p) => <StatusChip state={p.consent ? "approved" : "notYet"} words={p.consent ? "yes" : "not asked yet"} compact />,
    },
    {
      key: "actions",
      keep: true,
      label: "Their parent app",
      value: (p) => (p.phone ? `See ${p.first}'s app, Copy sign-in link` : ""),
      cell: (p) =>
        p.phone ? (
          <div className="flex flex-wrap gap-2">
            {/* Nimish 21 Dec read "See as parent" as "Set as parent": the button says whose app it opens, and that nothing changes */}
            <form action={seeAsParent}>
              <input type="hidden" name="family" value={id} />
              <input type="hidden" name="parent" value={p.id} />
              <button type="submit" className="b-act b-act-sm" aria-label={`See as parent ${p.first}: see ${p.first}'s app, read only`} title={`Opens the parent app exactly as ${p.first} sees it. Read only: nothing is changed or sent.`}>
                See {p.first}&rsquo;s app
              </button>
            </form>
            {booking ? <TellButton href={`/fees/care/invite/${p.id}?month=${booking}`} parent={p.first} words="Send daycare booking link" /> : null}
            <SignInLink family={id} parent={p.id} first={p.first} live={live.has(p.id)} />
          </div>
        ) : (
          <span className={MUTED}>no phone, so no app</span>
        ),
    },
  ];

  // Fees: one row for each thing a year charges (school fees, transport, daycare, clubs; ADR 0296): the bill, what is paid (its bar under it), what is left and what of it is late
  type Year = Plan & { service: FeeService; m: Money | undefined };
  // only the years that charge this family: a year with no fee line is no row
  const years: Year[] = plans.flatMap((p) => (line?.services ?? []).filter((s) => s.plan === p.id).map((s) => ({ ...p, service: s.service, m: s })));
  const feeColumns: Column<Year>[] = [
    { key: "year", label: "Year", keep: true, width: "7rem", value: (y) => y.label },
    { key: "for", label: "For", keep: true, width: "8rem", value: (y) => SERVICE_WORDS[y.service] },
    { key: "bill", label: "Bill for the year", keep: true, num: true, width: "10rem", value: (y) => (y.m ? rs(y.m.owed) : "no fees") },
    {
      key: "paid", label: "Paid", keep: true, num: true, width: "12rem", value: (y) => (y.m ? y.m.paid : null),
      cell: (y) => {
        if (!y.m) return <span className={MUTED}>—</span>;
        const share = y.m.owed > 0 ? (y.m.paid / y.m.owed) * 100 : 0;
        return (
          <ShareBar band share={share} rest={y.m.late > 0 ? "act" : "quiet"} label={`${rs(y.m.paid)} of ${rs(y.m.owed)} paid, ${Math.round(share)}%`}>
            <strong className="num">{rs(y.m.paid)}</strong>
          </ShareBar>
        );
      },
    },
    { key: "left", label: "Left to pay", keep: true, num: true, width: "9rem", value: (y) => (y.m ? Math.max(0, y.m.balance) : null), cell: (y) => (!y.m ? "—" : y.m.balance <= 0 ? <span className="text-[var(--state-ok)]">paid up</span> : rs(y.m.balance)) },
    {
      key: "late", label: "Late now", keep: true, num: true, width: "14.5rem", tone: (y) => (y.m && y.m.late > 0 && y.m.balance > 0 ? "act" : undefined),
      value: (y) => (y.m ? Math.min(y.m.late, Math.max(0, y.m.balance)) : null),
      cell: (y) => (!y.m || y.m.late <= 0 || y.m.balance <= 0 ? <span className={MUTED}>nothing late</span> : <span className="text-[var(--state-late)]">{rs(Math.min(y.m.late, y.m.balance))}{y.m.lateSince ? ` since ${dateWords(y.m.lateSince)}` : ""}</span>),
    },
  ];
  const feeTone = (y: Year) => (y.m && y.m.owed > 0 ? shareTone((y.m.paid / y.m.owed) * 100) : null);
  const lateNow = years.reduce((t, y) => t + (y.m && y.m.balance > 0 ? Math.min(y.m.late, y.m.balance) : 0), 0);

  // Onboarding and care: the form per child, then this month's daycare and clubs
  const formRows = family.children.map((c) => ({ c, j: joining.get(c.id) }));
  type FormRow = (typeof formRows)[number];
  const formColumns: Column<FormRow>[] = [
    { key: "child", label: "Child", keep: true, width: "14rem", value: (r) => r.c.first, cell: (r) => <EntityLink kind="child" id={r.c.id}>{r.c.first} {r.c.last}</EntityLink> },
    {
      key: "state", label: "Onboarding form", keep: true, width: "16rem",
      value: (r) => (r.j?.signed_at ? "signed" : r.j ? `${r.j.parts_done} of ${r.j.parts_needed} parts filled` : "not sent yet"),
      cell: (r) =>
        r.j?.signed_at ? <StatusChip state="approved" words={`signed ${dateWords(r.j.signed_at.slice(0, 10))}`} compact />
        : r.j ? <StatusChip state="waiting" words={`${r.j.parts_done} of ${r.j.parts_needed} parts filled`} compact />
        : <StatusChip state="notYet" words="not sent yet" compact />,
    },
    { key: "sent", label: "Last sent", width: "9rem", value: (r) => (r.j?.whatsapp_at ? dateWords(r.j.whatsapp_at.slice(0, 10)) : "—") },
    {
      key: "act", label: "What to do", keep: true, value: (r) => (r.j?.signed_at ? "" : "Send"),
      cell: (r) =>
        r.j?.signed_at ? null : (
          <ActionAnchor kind="send" small href={`/setup/families/joining/${r.c.id}`} target="_blank" rel="noopener" aria-label={r.j?.whatsapp_at ? "Resend the Onboarding Form" : "Send the Onboarding Form"}>
            {r.j?.whatsapp_at ? "Resend on WhatsApp" : "Send on WhatsApp"}
          </ActionAnchor>
        ),
    },
  ];
  const care = line ? [...line.daycare.map((d) => ({ key: `d${d.first}`, chip: <ServiceChip service="daycare" label={`${d.first} · ${d.hours} h a day`} /> })), ...[...new Set(line.clubs)].map((c) => ({ key: `c${c}`, chip: <ServiceChip service="club" label={c} /> }))] : [];
  const askedColumns: Column<Question>[] = [
    { key: "on", label: "Asked on", keep: true, width: "8rem", value: (q) => dateWords(q.on) },
    { key: "kind", label: "About", keep: true, width: "10rem", value: (q) => q.kind, cell: (q) => <TicketChip kind={q.kind as TicketKind} /> },
    { key: "words", label: "Question", keep: true, value: (q) => q.body },
    { key: "reply", label: "Reply", keep: true, width: "7rem", value: (q) => (q.ticket ? "Reply" : null),
      cell: (q) => (q.ticket && rights.includes("tickets") ? <ActionLink kind="send" small href={`/children/parents?t=${q.ticket}`}>Reply</ActionLink> : <span className={MUTED}>with their educator</span>) },
  ];
  const formsOpen = formRows.filter((r) => r.j && !r.j.signed_at).length;

  const tabs = [
    { key: "family", label: "Family" },
    { key: "fees", label: lateNow > 0 ? `Fees · ${rs(lateNow)} late` : "Fees" },
    { key: "onboarding", label: formsOpen ? `Onboarding · ${formsOpen} open` : "Onboarding" },
    { key: "messages", label: asked.length ? `Messages · ${asked.length} waiting` : "Messages" },
  ];
  return (
    <>
      <p className="mb-1">
        <strong>{takeaway}</strong>
      </p>
      <p className={`${MUTED} mb-4`}>
        {family.parents.length} {family.parents.length === 1 ? "parent" : "parents"}, {phones} with a phone.
      </p>
      {/* the family's one main action, on its own page (Nimish 23 Dec: "there is no place to record") */}
      {money ? (
        <div className="mb-4 flex flex-wrap items-center gap-x-[var(--space-5)] gap-y-[var(--space-2)]">
          <RecordHere id={id} name={family.heading} day={today} refused={refused} />
          {/* the reminder asks the engine: the page never waits for it */}
          <Suspense fallback={null}><RemindHere id={id} actor={me} /></Suspense>
        </div>
      ) : null}
      <PanelTabs key={id} tabs={tabs} initial={tabs.some((t) => t.key === tab) ? tab : "family"}>
        <div className="grid gap-[var(--space-6)] pt-[var(--space-3)]">
          <section aria-label="Children">
            <h2 className="mb-2 text-body">Children</h2>
            <DataTable label="Children" columns={childColumns} rows={family.children} rowKey={(c) => c.id} limit={Math.max(1, family.children.length)} more={{ page: 1, href: () => "" }} />
          </section>
          <section aria-label="Parents">
            <h2 className="mb-2 text-body">Parents</h2>
            <DataTable label="Parents" columns={parentColumns} rows={family.parents} rowKey={(p) => p.id} limit={Math.max(1, family.parents.length)} more={{ page: 1, href: () => "" }} />
          </section>
        </div>
        <div className="grid gap-[var(--space-6)] pt-[var(--space-3)]">
          <Section
            title="Fees"
            label="Fees by year"
            why="School fees, transport, daycare and clubs each on their own line, paid of the year's bill. The bar fills as it is paid: green from 75%, amber from 50%, red under 50%."
          >
            {years.length ? (
              <DataTable label="Fees by year" columns={feeColumns} rows={years} rowKey={(y) => `${y.id}-${y.service}`} limit={Math.max(1, years.length)} more={{ page: 1, href: () => "" }} />
            ) : (
              <EmptyState>No fee is charged to this family{family.children.some((c) => c.nd || c.xd) ? ": daycare is billed by the month, under Fees › Daycare and clubs." : "."}</EmptyState>
            )}
            {years.some((y) => feeTone(y) === "act") ? <p className={`${MUTED} mt-2`}>Less than half of a year&rsquo;s bill is paid.</p> : null}
          </Section>
          {money ? <FamilyPayments id={id} /> : null}
          {money ? <FamilyCharges id={id} actor={me} years={[...new Set(years.map((y) => y.label))]} today={today} /> : null}
        </div>
        <div className="grid gap-[var(--space-6)] pt-[var(--space-3)]">
          <Section title="Onboarding form" count={`${formRows.filter((r) => r.j?.signed_at).length} of ${formRows.length} signed`} why="The form the parent fills in the parent app after admission: health, contacts, home. Send opens the parent's WhatsApp with the link." label="Onboarding form">
            <DataTable label="Onboarding form" columns={formColumns} rows={formRows} rowKey={(r) => r.c.id} limit={Math.max(1, formRows.length)} more={{ page: 1, href: () => "" }} />
          </Section>
          <Section title="Daycare and clubs" count={care.length} why="This month's daycare bookings and the clubs a child is in." label="Daycare and clubs">
            {care.length ? <span className="flex flex-wrap gap-[var(--space-1)]">{care.map((c) => <span key={c.key}>{c.chip}</span>)}</span> : <EmptyState>No daycare booked and no club this month.</EmptyState>}
          </Section>
        </div>
        <div className="grid gap-[var(--space-6)] pt-[var(--space-3)]">
          <Section title="Parent questions waiting" count={asked.length} why="Questions this family asked that nobody has answered yet." aside={<Link href="/messages">Open Messages</Link>} label="Parent questions waiting">
            {asked.length ? <DataTable label="Parent questions waiting" columns={askedColumns} rows={asked} rowKey={(q) => q.id} limit={asked.length} more={{ page: 1, href: () => "" }} /> : <EmptyState>Nothing waiting from this family.</EmptyState>}
          </Section>
          <FamilyMessages family={id} />
        </div>
      </PanelTabs>
    </>
  );
}
