import Link from "@/components/link";
import { Suspense } from "react";
import { FamilyCharges, FamilyPayments, FamilyYears, RecordHere, familyAccounts, feeFigures } from "@/app/(app)/fees/family-pay";
import { bookingMonth } from "@/app/(app)/fees/care/data";
import { inviteCard } from "@/app/(app)/fees/care/tell";
import { newestPlan, reminder, waHref, type Reminder } from "@/app/(app)/fees/data";
import { messagesOfFamily } from "@/app/(app)/messages/data";
import { Avatar } from "@/components/avatar";
import { DataTable } from "@/components/data-table";
import { PanelTabs } from "@/components/detail-panel-client";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { GradeChip } from "@/components/grade-chip";
import { Section } from "@/components/section";
import { ServiceChip } from "@/components/service-chip";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { ActionAnchor, ActionLink } from "@/components/ui/action";
import { sql } from "@/lib/db";
import { formStatus } from "@/lib/joining-form";
import { studentNo } from "@/lib/numbers";
import { liveLinks } from "@/lib/page-link";
import { myRights } from "@/lib/rights";
import { schoolToday } from "@/lib/school-clock";
import { whoAnswers } from "@/lib/ticket-words";
import { dueWords } from "@/lib/tickets";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import "../families.css";
import { choices, familyAsked, familyList, feePlans, nextYear, oneFamily, type Asked, type Child, type Parent } from "../data";
import { seeAsParent } from "./actions";
import { AddBirthday } from "./add-birthday";
import { Correct } from "./correct";
import { MessageWindow, type Remind } from "./message-window";
import { RaiseWindow, type RaiseGroup } from "./raise-window";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
// the grade's name comes from the `grade` table (data.ts), never written here
const programme = (grade: string | null, campus: string | null, daycare: boolean) => [grade, campus, daycare ? "daycare" : null].filter(Boolean).join(" · ");
/** Old addresses named the tabs before ADR 0308: they open the tab that holds the same thing now. */
const TAB: Record<string, string> = { fees: "fees", tickets: "tickets", messages: "tickets", details: "details", family: "details", onboarding: "details" };

export type FamilyRead = NonNullable<Awaited<ReturnType<typeof oneFamily>>>;

/** One family, read for the office: none when the id is not a family this person may see. */
export async function readFamily(id: string, email: string) {
  const next = await nextYear();
  const family = UUID.test(id) ? await oneFamily(id, next, email) : null;
  return family ? { family, next } : null;
}

/** The parents' reminder, as the Message window shows it: the words each parent would get, or why there is none. */
function reminders(id: string, got: Reminder | { down: string }): Remind | null {
  if ("down" in got) return { none: got.down };
  if (got.state === "held") return { none: "No reminder yet: this family's fees need a check first." };
  if (got.state === "no phone") return { none: "No parent of this family has a phone number on record." };
  if (got.state !== "due") return null; // nothing is due: no reminder to offer
  const words = (link: string) => { try { return new URL(link).searchParams.get("text") ?? ""; } catch { return ""; } };
  return { due: got.due, payLink: Boolean(got.pay_links), links: got.reminders.map((r, i) => ({ first: r.parent_first_name, href: waHref(id, i, got, r.wa_link), words: words(r.wa_link) })) };
}
type Win = Omit<Parameters<typeof MessageWindow>[0], "remind">;
/** The Message window once the engine has said what is due: the page never waits for it. */
async function Message({ due, ...rest }: Win & { due: Promise<Reminder | { down: string }> | null }) {
  return <MessageWindow {...rest} remind={due ? reminders(rest.family, await due) : null} />;
}

/** What the family asked and what the school sent, in one list, newest first. */
type Said = { key: string; at: string; kind: "ticket" | "sent"; words: string; about: string | null; from: string; state: React.ReactNode };

/** One family's page (ADR 0308): who they are and how to reach them, then Fees (first, what the office comes for), Tickets and messages, and
 *  Details. `tab`: the tab the address names; `raised`: the ticket just raised. */
export async function FamilyView({ id, family, next, tab, me, refused, raised }: { id: string; family: FamilyRead; next: Awaited<ReturnType<typeof nextYear>>; tab?: string; me: string; refused?: string; raised?: string }) {
  const [options, plans, joining, rights, asked, sent, links, today, plan] = await Promise.all([choices(), feePlans(), formStatus(), myRights(), familyAsked(id, me), messagesOfFamily(id), liveLinks(id), schoolToday(), newestPlan()]);
  // the same line as the family's row on Families: daycare and clubs, read once; and each year's account
  const [[line], accounts] = await Promise.all([familyList("", next, plans, [], me, id), familyAccounts(id, me, plans.map((p) => p.label))]);
  const live = new Set(links.map((l) => l.parent));
  // the parent's daycare and clubs message in one press, while that month's booking is open (ADR 0280)
  const month = rights.includes("care") ? await bookingMonth() : null;
  const card = month ? await inviteCard(month) : null;
  const booking = card && today >= card.opens && today <= card.closes ? month : null;
  const money = rights.includes("fees");
  const label = next?.label ?? "Next year";
  const figures = feeFigures(accounts, today);
  const late = figures.find((f) => f.id === "late" && f.tone === "act");

  // the two windows: what the school sends this family, and what the family said
  const window = {
    family: id, title: family.heading, booking,
    to: family.parents.map((p) => ({ id: p.id, first: p.first, relation: p.relation, phone: Boolean(p.phone), live: live.has(p.id) })),
    forms: family.children.filter((c) => !joining.get(c.id)?.signed_at && (joining.has(c.id) || !c.ng || c.intake === "new")).map((c) => ({ id: c.id, first: c.first, again: Boolean(joining.get(c.id)?.whatsapp_at) })),
  };
  const due = money ? reminder(id, me) : null;
  const types = rights.includes("tickets") && family.parents.length ? await sql<{ code: string; group_label: string; label: string; owner_role: string | null }[]>`select code, group_label, label, owner_role from pii.parent_ticket_types(${family.parents[0].id})` : [];
  const groups: RaiseGroup[] = [...Map.groupBy(types, (t) => t.group_label)].map(([g, ts]) => ({ label: g, types: ts.map((t) => ({ code: t.code, label: t.label, who: whoAnswers(t.owner_role, "the class educator") })) }));

  const childColumns: Column<Child>[] = [
    { key: "child", label: "Child", keep: true, value: (c) => `${c.first} ${c.last}`, cell: (c) => <EntityLink kind="child" id={c.id}>{c.first} {c.last}</EntityLink> },
    { key: "no", label: "No.", width: "5rem", value: (c) => studentNo(c.no) },
    {
      key: "born", label: "Birthday", keep: true, width: "9rem", value: (c) => (c.born ? "on record" : "missing"),
      cell: (c) => (c.born ? <StatusChip state="done" words="on record" compact /> : <AddBirthday child={c.id} first={c.first} />),
    },
    { key: "now", label: "Class now", keep: true, width: "11rem", value: (c) => programme(c.ng, c.nc, c.nd) || "—" },
    {
      key: "next", label: `Next year, ${label}`, keep: true, value: (c) => programme(c.xg, c.xc, c.xd),
      cell: (c) =>
        c.xg ? (
          <span className="fam-in">
            {programme(c.xg, c.xc, c.xd)}
            {c.xs === "office" ? <StatusChip state="approved" words={`set by office “${c.xnote}”`} compact wrap /> : null}
            <Correct child={c.id} gradeCode={c.xgCode} campusId={c.xcId} daycare={c.xd} options={options} />
          </span>
        ) : c.xd ? (
          <ServiceChip service="daycare" label={programme(null, c.xc, true) || "daycare"} />
        ) : (
          <StatusChip state="toCheck" words="not set yet" compact />
        ),
    },
    {
      key: "care", label: "Daycare and clubs", keep: true, width: "12rem", value: (c) => [...(line?.daycare ?? []), ...(line?.clubs ?? [])].filter((d) => d.first === c.first).length,
      cell: (c) => (
        <span className="fam-in">
          {(line?.daycare ?? []).filter((d) => d.first === c.first).map((d) => <ServiceChip key="d" service="daycare" label={`${d.hours} h a day`} />)}
          {(line?.clubs ?? []).filter((d) => d.first === c.first).map((d) => <ServiceChip key={d.name} service="club" label={d.name} />)}
        </span>
      ),
    },
    // a child here before the record began has no date: the cell stays empty
    { key: "joined", label: "Joined", keep: true, width: "8rem", value: (c) => (c.joinedOn ? dateWords(c.joinedOn) : null) },
  ];
  const parentColumns: Column<Parent>[] = [
    { key: "parent", label: "Parent", keep: true, value: (p) => `${p.first} ${p.last}`.trim(), cell: (p) => <EntityLink kind="family" id={id}>{`${p.first} ${p.last}`.trim()}</EntityLink> },
    { key: "relation", label: "Relation", keep: true, width: "8rem", value: (p) => p.relation },
    { key: "phone", label: "Phone", keep: true, width: "10rem", value: (p) => p.phone, cell: (p) => (p.phone ? <span className="num whitespace-nowrap">{p.phone}</span> : <span className={MUTED}>none</span>) },
    { key: "email", label: "Email", keep: true, value: (p) => p.email },
    {
      key: "actions", label: "Their parent app", keep: true, width: "14rem", value: (p) => (p.phone ? `See the app as ${p.first}` : null),
      cell: (p) =>
        p.phone ? (
          // Nimish 21 Dec read "See as parent" as "Set as parent": the button says whose app it opens, and that nothing changes
          <form action={seeAsParent}>
            <input type="hidden" name="family" value={id} />
            <input type="hidden" name="parent" value={p.id} />
            <button type="submit" className="b-act b-act-sm" aria-label={`See as parent ${p.first}: see ${p.first}'s app, read only`} title={`Opens the parent app exactly as ${p.first} sees it. Read only: nothing is changed or sent.`}>
              See the app as {p.first}
            </button>
          </form>
        ) : (
          <span className={MUTED}>no phone, so no app</span>
        ),
    },
  ];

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
    { key: "sent", label: "Last sent", width: "9rem", value: (r) => (r.j?.whatsapp_at ? dateWords(r.j.whatsapp_at.slice(0, 10)) : null) },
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

  // Tickets and messages: what the family asked and what the school sent, one list
  const mayOpen = rights.includes("tickets");
  const now = new Date().getTime();
  const stands = (a: Asked) => {
    if (a.answered) return <StatusChip state="answered" words={`Answered ${dateWords(a.answered)}`} compact />;
    if (a.state === "resolved") return <StatusChip state="answered" words="Closed" compact />;
    const d = a.ticket && a.state ? dueWords({ state: a.state, reply_due: a.due, replied_at: a.replied }, now) : null;
    return (
      <span className="fam-in">
        <StatusChip state={d?.late ? "overdue" : "waiting"} words={d && a.due ? `Reply ${d.words}` : "Waiting for a reply"} compact />
        {a.ticket && mayOpen ? <ActionLink kind="send" small href={`/children/parents?t=${a.ticket}`}>Reply</ActionLink> : null}
      </span>
    );
  };
  const WAY: Record<string, string> = { email: "The school, by email", whatsapp: "The school, on WhatsApp" };
  const SENT: Record<string, ["done" | "overdue" | "waiting" | "stopped", string]> = { sent: ["done", "Sent"], failed: ["overdue", "Not sent"], queued: ["waiting", "Waiting to go"], stopped: ["stopped", "Stopped"] };
  const said: Said[] = [
    ...asked.map((a): Said => ({ key: a.id, at: a.at, kind: "ticket", about: a.type, words: a.body, from: `${a.who}, ${a.office ? "written down by the office" : "in the app"}`, state: stands(a) })),
    ...sent.map((m): Said => ({ key: `${m.id}-${m.channel}-${m.sent_at}`, at: m.sent_at ?? "", kind: "sent", about: null, words: m.title, from: WAY[m.channel] ?? "The school", state: <StatusChip state={(SENT[m.state] ?? SENT.queued)[0]} words={(SENT[m.state] ?? SENT.queued)[1]} compact /> })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const saidColumns: Column<Said>[] = [
    { key: "at", label: "Date", keep: true, width: "8rem", value: (r) => r.at, cell: (r) => (r.at ? <span className="num whitespace-nowrap">{dateWords(r.at.slice(0, 10))}</span> : null) },
    { key: "kind", label: "Kind", keep: true, width: "7rem", value: (r) => (r.kind === "ticket" ? "Ticket" : "Message") },
    { key: "about", label: "About", keep: true, width: "12rem", value: (r) => r.about },
    { key: "words", label: "What it said", keep: true, value: (r) => r.words },
    { key: "from", label: "From", keep: true, width: "14rem", value: (r) => r.from },
    { key: "state", label: "Where it stands", keep: true, width: "14rem", value: (r) => r.kind, cell: (r) => r.state },
  ];
  const openNow = asked.filter((a) => !a.answered && a.state !== "resolved").length;

  const tabs = [
    { key: "fees", label: "Fees", chip: late ? { state: "feeOverdue" as const, words: `${late.value} late` } : undefined },
    { key: "tickets", label: "Tickets and messages", chip: openNow ? { state: "waitingOnUs" as const, words: `${openNow} open` } : undefined },
    { key: "details", label: "Details" },
  ];
  return (
    <>
      <div className="fam-head">
        <div className="fam-in">
          {family.children.map((c) => (
            <span key={c.id} className="fam-kid">
              <Avatar name={`${c.first} ${c.last}`} grade={c.ngCode ?? undefined} />
              <EntityLink kind="child" id={c.id}>{c.first}</EntityLink>
              {c.ngCode && c.ng ? <GradeChip grade={c.ngCode} label={c.ng} /> : null}
            </span>
          ))}
          {family.parents.map((p) => (
            <span key={p.id} className="fam-who">
              {p.first}{p.relation ? `, ${p.relation.toLowerCase()}` : ""}{p.phone ? " " : ", "}{p.phone ? <a className="num" href={`tel:${p.phone.replace(/[^\d+]/g, "")}`}>{p.phone}</a> : <span>no phone</span>}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap gap-[var(--space-2)]">
          {groups.length ? <RaiseWindow key={raised ?? ""} family={id} title={family.heading} parents={family.parents.map((p) => ({ id: p.id, first: p.first }))} kids={family.children.map((c) => ({ id: c.id, first: c.first }))} groups={groups} day={today} /> : null}
          <Suspense fallback={<MessageWindow {...window} remind={null} />}><Message {...window} due={due} /></Suspense>
        </div>
      </div>
      <PanelTabs key={id} tabs={tabs} initial={TAB[tab ?? ""] ?? "fees"}>
        <div className="grid gap-[var(--space-4)] pt-[var(--space-2)]">
          <div className="fam-head">
            <StatTiles label="This family's fees" stats={figures} />
            {/* the family's one main action, on its own page (Nimish 23 Dec: "there is no place to record") */}
            {money ? (
              <div className="flex flex-wrap items-center gap-[var(--space-2)]">
                {late ? <Suspense fallback={null}><Message {...window} due={due} start="fees" /></Suspense> : null}
                <RecordHere id={id} name={family.heading} day={today} refused={refused} />
              </div>
            ) : null}
          </div>
          {/* a payment the parent says they made is no payment until the office has checked it: said here, where they are asked about it */}
          {money && line?.claims ? (
            <p className="m-0" data-claims-waiting>
              {line.claims === 1 ? "One payment this family sent" : `${line.claims} payments this family sent`} {line.claims === 1 ? "waits" : "wait"} to be checked against the bank, and is not counted above until then.{" "}
              {rights.includes("care") ? <Link href="/fees/care?show=claims" className="text-[var(--link)] underline">Check the payments</Link> : null}
            </p>
          ) : null}
          <FamilyYears accounts={accounts} next={next?.label} today={today} soon={plan?.soon ?? 0} />
          {money ? <FamilyPayments id={id} /> : null}
          {money ? (
            <details className="b-fold">
              <summary>Change a fee, or add a charge or transport</summary>
              <FamilyCharges id={id} actor={me} accounts={accounts} today={today} />
            </details>
          ) : null}
        </div>
        <div className="pt-[var(--space-3)]">
          <section aria-label="Tickets and messages">
            {said.length ? <DataTable label="Tickets and messages" columns={saidColumns} rows={said} rowKey={(r) => r.key} wide selected={(r) => r.key === raised} /> : <EmptyState>This family has asked nothing, and no message was sent to them from here.</EmptyState>}
          </section>
        </div>
        <div className="grid gap-[var(--space-4)] pt-[var(--space-3)]">
          <Section title="Parents" label="Parents">
            <DataTable label="Parents" columns={parentColumns} rows={family.parents} rowKey={(p) => p.id} wide />
          </Section>
          <Section title="Children" label="Children">
            <DataTable label="Children" columns={childColumns} rows={family.children} rowKey={(c) => c.id} wide />
          </Section>
          <Section title="Onboarding form" count={`${formRows.filter((r) => r.j?.signed_at).length} of ${formRows.length} signed`} why="The form a parent fills in the parent app after admission: health, contacts, home. Send opens the parent's WhatsApp with the link." label="Onboarding form">
            <DataTable label="Onboarding form" columns={formColumns} rows={formRows} rowKey={(r) => r.c.id} />
          </Section>
        </div>
      </PanelTabs>
    </>
  );
}
