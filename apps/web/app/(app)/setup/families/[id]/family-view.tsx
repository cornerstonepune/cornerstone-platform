import { FamilyFees, RecordHere, familyAt, familyMoney, lateNow, owingOf } from "@/app/(app)/fees/family-fees";
import { bookingMonth, claimsToCheck, rates, waitingForParents } from "@/app/(app)/fees/care/data";
import { inviteCard } from "@/app/(app)/fees/care/tell";
import { planYears, newestPlan, reminder, waHref, type Reminder } from "@/app/(app)/fees/data";
import { busOf, routes, thisMonth } from "@/app/(app)/fees/transport/data";
import { messagesOfFamily } from "@/app/(app)/messages/data";
import { Avatar } from "@/components/avatar";
import { DataTable } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { FreshOnReturn } from "@/components/fresh-on-return";
import { GradeChip } from "@/components/grade-chip";
import { Section } from "@/components/section";
import { ServiceChip } from "@/components/service-chip";
import { StatusChip } from "@/components/status-chip";
import { sql } from "@/lib/db";
import { formStatus } from "@/lib/joining-form";
import { studentNo } from "@/lib/numbers";
import { liveLinks } from "@/lib/page-link";
import { myRights } from "@/lib/rights";
import { schoolToday } from "@/lib/school-clock";
import { whoAnswers } from "@/lib/ticket-words";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import "../families.css";
import { choices, familyAsked, familyList, feePlans, nextYear, oneFamily, type Child, type Parent } from "../data";
import { seeAsParent } from "./actions";
import { AddBirthday } from "./add-birthday";
import { CareWindow, type Desk } from "./care-window";
import { Correct } from "./correct";
import { Happened } from "./happened";
import { InvoiceWindow } from "./invoice-window";
import { MessageWindow, type Remind } from "./message-window";
import { OpenNow } from "./open-now";
import { RaiseWindow, type RaiseGroup } from "./raise-window";
import { clubsOf, clubsRunning, daycareOf, namer, receiptsToSend, toldFamily, weeksOf } from "./story";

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

/** The parents' reminder, as the Message window shows it: the words each parent would get, or why there is none. */
function reminders(id: string, got: Reminder | { down: string }): Remind | null {
  if ("down" in got) return { none: got.down };
  if (got.state === "held") return { none: "No reminder yet: this family's fees need a check first." };
  if (got.state === "no phone") return { none: "No parent of this family has a phone number on record." };
  if (got.state !== "due") return null; // nothing is due: no reminder to offer
  const words = (link: string) => { try { return new URL(link).searchParams.get("text") ?? ""; } catch { return ""; } };
  return { due: got.due, payLink: Boolean(got.pay_links), links: got.reminders.map((r, i) => ({ first: r.parent_first_name, href: waHref(id, i, got, r.wa_link), words: words(r.wa_link) })) };
}

/** One family's page (ADR 0334; Nimish, 2 Jan: "all of that should be there in like one simple place, one page"): who they are, what is open now with its
 *  one next step, their fees, what happened, and their details, under each other with no tabs. `year`: the fee year the address names; `refused`: a
 *  payment that was not recorded; `twin`: a payment to check whose reference is another family's; `raised`: the ticket just raised; `invoice`: the day of a line just added to an invoice; `place`: the child
 *  and the month whose daycare, clubs and bus the list sent the office here to change; `said`: what a daycare or bus form just answered. */
export async function FamilyView({ id, family, next, me, year, refused, twin, raised, invoice, place, said }: { id: string; family: FamilyRead; next: Awaited<ReturnType<typeof nextYear>>; me: string; year?: string; refused?: string; twin?: string; raised?: string; invoice?: string; place?: { child: string; month: string }; said?: string }) {
  const [rights, today, plans, years, plan] = await Promise.all([myRights(), schoolToday(), feePlans(), planYears(), newestPlan()]);
  const [fees, care, receipts, tickets] = [rights.includes("fees"), rights.includes("care"), rights.includes("receipts"), rights.includes("tickets")];
  const [month, now] = await Promise.all([care ? bookingMonth() : null, thisMonth()]);
  const from = familyAt(id, year);
  const [options, joining, asked, sent, links, [line], money, told, booked, clubs, unsent, claims, card, card_rates, waiting, weeks, running, by, buses, ways] = await Promise.all([
    choices(), formStatus(), familyAsked(id, me), messagesOfFamily(id), liveLinks(id), familyList("", next, plans, [], me, id),
    familyMoney(id, me, years.length ? years : plans.map((p) => p.label)), toldFamily(id), daycareOf(id), clubsOf(id),
    receipts ? receiptsToSend(id) : [], care ? claimsToCheck(id) : [], month ? inviteCard(month) : null, care ? rates() : null,
    month ? waitingForParents(month, me, id) : [], care ? weeksOf(id, place?.month) : [], care ? clubsRunning() : [], namer(),
    fees ? busOf(id) : [], fees ? routes(now) : [],
  ]);
  const live = new Set(links.map((l) => l.parent));
  // the parent's daycare and clubs message, while that month's booking is open (ADR 0280)
  const booking = month && card && today >= card.opens && today <= card.closes ? month : null;
  const step = (card_rates?.window?.step_minutes ?? 15) * 60;
  const pays = fees ? (money.years[0]?.payments ?? []) : [];
  const checks = fees ? (money.years[0]?.checks ?? []) : [];
  const owing = fees ? owingOf(money) : [];
  // something new is charged to the year that runs now, never to the one still to come
  const thisYear = money.years.filter((a) => a.year !== next?.label).at(-1)?.year ?? plan?.label ?? "";
  // the month a place is booked in: the one the list names while it can still be booked, else the one parents book now; the bus changes from next month on
  const toBook = month && (place && place.month >= now ? place.month : month);
  const nextMonth = new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5)), 1)).toISOString().slice(0, 7);
  const desk: Desk = {
    day: today, from,
    care: toBook ? { month: toBook, step, clubs: running, campus: card?.campus && `${toBook}-01` >= card.campus.from ? card.campus.name : null } : null,
    bus: fees ? { month: place && place.month > nextMonth ? place.month : nextMonth, routes: ways.filter((r) => r.active).map(({ id: route, name, fee }) => ({ id: route, name, fee })) } : null,
  };

  // the two windows: what the school sends this family, and what the family said
  const window = {
    family: id, title: family.heading, booking,
    to: family.parents.map((p) => ({ id: p.id, first: p.first, relation: p.relation, phone: Boolean(p.phone), live: live.has(p.id) })),
    forms: family.children.filter((c) => !joining.get(c.id)?.signed_at).map((c) => ({ id: c.id, first: c.first, again: Boolean(joining.get(c.id)?.whatsapp_at) })),
  };
  const types = tickets && family.parents.length ? await sql<{ code: string; group_label: string; label: string; owner_role: string | null }[]>`select code, group_label, label, owner_role from pii.parent_ticket_types(${family.parents[0].id})` : [];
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
      key: "next", label: `Next year, ${next?.label ?? ""}`.replace(/, $/, ""), keep: true, value: (c) => programme(c.xg, c.xc, c.xd),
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
      key: "care", label: "Daycare, clubs, bus", keep: true, width: "17rem", value: (c) => [...(line?.daycare ?? []), ...(line?.clubs ?? [])].filter((d) => d.first === c.first).length + buses.filter((b) => b.child === c.id).length,
      cell: (c) => (
        <span className="fam-in">
          {(line?.daycare ?? []).filter((d) => d.first === c.first).map((d) => <ServiceChip key="d" service="daycare" label={`${d.hours} h a day`} />)}
          {(line?.clubs ?? []).filter((d) => d.first === c.first).map((d) => <ServiceChip key={d.name} service="club" label={d.name} />)}
          {buses.filter((b) => b.child === c.id && b.from <= now).map((b) => <ServiceChip key={`${b.route}${b.from}`} service="bus" label={b.route} />)}
          {care || fees ? (
            <CareWindow key={`${place?.child === c.id ? place.month : ""}${said ?? ""}${weeks.length}${buses.length}`} child={c} weeks={weeks.filter((w) => w.child === c.id)} waits={toBook === month ? waiting.find((w) => w.childId === c.id) : undefined}
              bus={buses.filter((b) => b.child === c.id)} desk={desk} open={place?.child === c.id} />
          ) : null}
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

  return (
    <FreshOnReturn>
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
          {/* Nimish 23 Dec: "there is no place to record" */}
          {fees ? <RecordHere id={id} name={family.heading} day={today} refused={refused} /> : null}
          {fees ? (
            <InvoiceWindow key={`${invoice ?? ""}${owing.length}`} family={id} title={family.heading} owing={owing} today={today} to={family.parents.filter((p) => p.phone).map((p) => ({ id: p.id, first: p.first }))} held={checks.length > 0}
              kids={family.children.map((c) => ({ id: c.id, first: c.first }))} year={thisYear} from={familyAt(id, thisYear)} at={invoice} />
          ) : null}
          {/* the page never waits for the engine to say what is due */}
          <MessageWindow {...window} remind={fees ? reminder(id, me).then((got) => reminders(id, got)) : Promise.resolve(null)} />
          {groups.length ? <RaiseWindow key={raised ?? ""} family={id} title={family.heading} parents={family.parents.map((p) => ({ id: p.id, first: p.first }))} kids={family.children.map((c) => ({ id: c.id, first: c.first }))} groups={groups} day={today} /> : null}
        </div>
      </div>
      <div className="grid gap-[var(--space-5)]">
        <OpenNow
          family={id} name={family.heading} year={year} day={today} parents={family.parents} kids={family.children} told={told} rights={{ money: fees, receipts, care, tickets }}
          claims={claims} unsent={unsent} emailable={family.parents.some((p) => p.email)} checks={checks} late={fees ? lateNow(money) : null} owing={owing} twin={twin} asked={asked} forms={joining}
          cheques={pays.filter((p) => p.route === "cheque" && !p.event && !p.reverses && !p.reversedBy && !p.part)}
          booking={month && card && waiting.length ? { month, opens: card.opens, closes: card.closes, step, waiting } : null}
        />
        <FamilyFees id={id} actor={me} money={money} soon={plan?.soon ?? 0} next={next?.label} open={year} may={fees} />
        <Happened family={id} money={fees ? money : null} parents={family.parents} kids={family.children} told={told} booked={booked} clubs={clubs} asked={asked} sent={sent} forms={joining} by={by} rights={{ receipts }} raised={raised} year={year} />
        <Section title="Parents" label="Parents">
          <DataTable label="Parents" columns={parentColumns} rows={family.parents} rowKey={(p) => p.id} wide />
        </Section>
        <Section title="Children" label="Children">
          <DataTable label="Children" columns={childColumns} rows={family.children} rowKey={(c) => c.id} wide />
        </Section>
      </div>
    </FreshOnReturn>
  );
}
