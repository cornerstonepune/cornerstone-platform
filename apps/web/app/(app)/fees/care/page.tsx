import { redirect } from "next/navigation";
import { KeepRun } from "@/app/(app)/setup/families/next-family";
import { StepButton } from "@/app/(app)/setup/families/step-button";
import { familyList, feePlans, nextYear } from "@/app/(app)/setup/families/data";
import { waitsOf, type NextStep } from "@/app/(app)/setup/families/waits";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { FilterBar } from "@/components/filter-bar";
import { GradeChip } from "@/components/grade-chip";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { ServiceChip } from "@/components/service-chip";
import { StatusChip, type State } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import { WeekStrip } from "@/components/week-strip";
import { requireStaff } from "@/lib/auth";
import { coversOf } from "@/lib/fee-services";
import { namesMayShow } from "@/lib/queries-coordinator";
import { myRights, requireRight } from "@/lib/rights";
import { schoolToday } from "@/lib/school-clock";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import { rs } from "../data";
import { invoiceHref } from "../invoice";
import { mobile } from "../receipts/data";
import { yearlyOnly } from "../transport/data";
import { monthWords } from "../transport/words";
import { bookingMonth, claim, REFUSED, waitingForParents } from "./data";
import { placesOf, type Place, type Stands } from "./places";
import { inviteCard } from "./tell";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/fees/care";
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const shift = (m: string, by: number) => {
  const n = Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1 + by;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
};
const nameOf = (m: string) => monthWords(m).split(" ")[0];
const CHIP: Record<Stands, { state: State; words: string }> = {
  check: { state: "toCheck", words: "Payment to check" },
  late: { state: "overdue", words: "Late" },
  new: { state: "waiting", words: "Not booked" },
  due: { state: "waiting", words: "To pay" },
  paid: { state: "done", words: "Paid" },
  open: { state: "notYet", words: "Not charged yet" },
  gone: { state: "stopped", words: "Not continuing" },
};
// the tags over the list: what needs the office, then which of the three
const TAGS: Record<string, (p: Place) => boolean> = {
  new: (p) => p.stands === "new", check: (p) => p.stands === "check", pay: (p) => p.stands === "late" || p.stands === "due",
  daycare: (p) => p.service === "daycare", clubs: (p) => p.service === "clubs", bus: (p) => p.service === "transport",
};
// the desk's tabs before ADR 0338, by their address
const OLD: Record<string, string> = { bookings: "daycare", tell: "new" };

// Daycare, clubs, bus (ADR 0338): one list of every child's place in a month, where each stands and its one next step. A place is booked, changed, paid and stopped on the
// family's own page. Office only: daycare and clubs to whoever keeps daycare, the bus to whoever keeps fees.
export default async function CarePage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Daycare, clubs, bus" />;
  const [care, fees] = await Promise.all([requireRight("care"), requireRight("fees")]);
  if (!care && !fees) return <NotYours what="Daycare, clubs, bus" right />;
  const q = await searchParams;
  if (q.claim || q.show === "claims") {
    const one = care && q.claim ? await claim(q.claim) : null;
    redirect(one ? `/setup/families/${one.familyId}` : "/setup/families?show=claims");
  }
  if (q.show === "rates") redirect("/setup/care");

  const [today, rights, booking] = await Promise.all([schoolToday(), myRights(), bookingMonth()]);
  const now = today.slice(0, 7);
  const month = q.month && MONTH.test(q.month) ? q.month : now;
  const show = OLD[q.show ?? ""] ?? (q.show && q.show in TAGS ? q.show : "");
  const want = (q.q ?? "").trim().slice(0, 60).toLowerCase();
  const at = (p: Record<string, string>) => `${HERE}?${new URLSearchParams(p)}`;
  const [{ places, down }, card, ahead, yearly] = await Promise.all([
    placesOf(month, me.email, today, { care, fees }),
    care ? inviteCard(month) : null,
    // the month parents book now, when it is not the one on show
    care && booking !== month ? Promise.all([inviteCard(booking), waitingForParents(booking, me.email)]) : null,
    fees ? yearlyOnly(month) : null,
  ]);
  const found = want ? places.filter((p) => p.name.toLowerCase().includes(want)) : places;
  const count = (tag: string) => found.filter(TAGS[tag]).length;
  const rows = show ? found.filter(TAGS[show]) : found;

  // what waits with each family, as its own page says it (ADR 0336)
  const [next, plans] = await Promise.all([nextYear(), feePlans()]);
  const lines = await familyList("", next, plans, [], me.email, [...new Set(places.map((p) => p.family))]);
  const waits = await waitsOf(lines, { me: me.email, rights, today, forms: new Map() });
  const phoned = new Set(lines.filter((f) => f.parents.some((p) => p.phone)).map((f) => f.id));
  const first = new Map(lines.map((f) => [f.id, f.parents.find((p) => mobile(p.phone))?.id])); // who a booking link goes to
  const open = card && today >= card.opens && today <= card.closes;
  /** Where a child's own week, clubs and bus are changed: the window on the family's page. */
  const change = (p: Place) => `/setup/families/${p.family}?care=${p.childId}&month=${month}`;
  const step = (p: Place): NextStep | undefined => {
    const has = waits.get(p.family) ?? [];
    const of = (kind: string) => has.find((w) => w.kind === kind)?.next;
    const page: NextStep = { say: "Open", act: "pay", href: `/setup/families/${p.family}` };
    if (p.stands === "check") return of("claim") ?? page;
    if (p.stands === "late") return of("late") ?? page;
    if (p.stands === "new") {
      // the month parents book now is among what waits; while the one before is kept open a little longer, this one may be open too
      if (month === booking) return of("book");
      return open && first.get(p.family) ? { say: "Send booking link", act: "send", href: `${HERE}/invite/${first.get(p.family)}?month=${month}`, chat: true } : undefined;
    }
    if (p.stands === "due") {
      if (!fees || of("check") || !phoned.has(p.family) || !p.due) return page;
      const sent = has.find((w) => w.kind === "invoice" && w.of && (!w.of.covers || w.of.covers === coversOf(p.service)) && w.of.upto >= p.due!);
      return sent?.next ?? { say: "Send invoice", act: "send", href: invoiceHref(p.family, 0, p.due, coversOf(p.service)), chat: true };
    }
    return p.stands === "paid" && p.lateFee > 0 ? { say: `Late fee ${rs(p.lateFee)}`, act: "pay", href: change(p) } : undefined;
  };
  /** What a chip cannot say: a place not held (ADR 0174), a late fee still to charge. */
  const more = (p: Place) =>
    p.stands === "paid" ? (p.lateFee > 0 ? "Paid late" : null)
    : p.notEnlisted ? (p.lateFee > 0 ? `Not enlisted, late fee ${rs(p.lateFee)}` : "Not enlisted: unpaid after the 10th")
    : p.lateFee > 0 ? `Late fee ${rs(p.lateFee)} to charge` : null;

  const columns: Column<Place>[] = [
    { key: "child", label: "Child", keep: true, width: "12rem", value: (p) => p.name, cell: (p) => <strong><EntityLink kind="child" id={p.childId}>{p.name}</EntityLink></strong> },
    { key: "class", label: "Class", keep: true, width: "7rem", value: (p) => p.gradeName, cell: (p) => (p.grade && p.gradeName ? <GradeChip grade={p.grade} label={p.gradeName} /> : null) },
    {
      key: "what", label: "What", keep: true, width: "10rem", value: (p) => `${p.service} ${p.of ?? ""}`,
      cell: (p) => <ServiceChip service={p.service === "transport" ? "bus" : p.service === "clubs" ? "club" : "daycare"} label={p.service === "transport" ? `Bus, ${p.of}` : p.of ?? undefined} />,
    },
    {
      key: "days", label: "Days", keep: true, value: (p) => p.times || p.pickup || null,
      cell: (p) => (
        <span>
          {p.service === "transport" ? `Every day${p.pickup ? `, from ${p.pickup}` : ""}` : p.days.length ? <WeekStrip days={p.days} words={p.times} said={p.stands === "new" ? "Last month" : p.service === "clubs" ? "Meets" : "Booked"} /> : null}
          {p.until ? <span className={`${MUTED} block`}>Stops after {monthWords(p.until)}</span> : null}
        </span>
      ),
    },
    { key: "fee", label: nameOf(month), keep: true, num: true, width: "6rem", value: (p) => p.fee, cell: (p) => (p.fee === null ? null : rs(p.fee)) },
    {
      key: "state", label: "Where it stands", keep: true, status: true, width: "12rem", value: (p) => CHIP[p.stands].words,
      cell: (p) => <span><StatusChip {...CHIP[p.stands]} {...(p.stands === "late" && p.due === today ? { words: "Due today" } : {})} compact />{more(p) ? <span className={`${MUTED} block`}>{more(p)}</span> : null}</span>,
    },
    { key: "step", label: "Next step", keep: true, width: "10.5rem", value: (p) => step(p)?.say ?? null, cell: (p) => { const go = step(p); return go ? <StepButton go={go} who={p.name} /> : null; } },
  ];
  const tags = [
    { value: "new", label: "Not booked", state: "wait" as const }, { value: "check", label: "Payment to check", state: "act" as const }, { value: "pay", label: "To pay", state: "wait" as const },
    { value: "daycare", label: "Daycare" }, { value: "clubs", label: "Clubs" }, { value: "bus", label: "Bus" },
  ].map((t) => ({ ...t, count: count(t.value) })).filter((t) => t.count || t.value === show);
  const unbooked = new Set(places.filter(TAGS.new).map((p) => p.family)).size;
  const [aheadCard, aheadWaits] = ahead ?? [null, []];

  return (
    <Screen stage="" trail={false} title="Daycare, clubs, bus" purpose="Every child's daycare, clubs and bus in a month: where each stands and its next step. Book or change one on the family's page.">
      {q.refused ? <Notice tone="terracotta" alert>{REFUSED[q.refused] ?? REFUSED.other}</Notice> : null}
      {down ? <Notice tone="terracotta" alert>{down} Daycare is not on this list until then.</Notice> : null}
      <div className="mb-[var(--space-2)] flex flex-wrap items-center gap-x-[var(--space-4)] gap-y-[var(--space-2)]">
        <nav aria-label="Month" className="flex items-center gap-[var(--space-2)]">
          <Button asChild variant="outline" size="sm"><Link href={at({ month: shift(month, -1), show })}>Previous month</Link></Button>
          <strong aria-current="page">{monthWords(month)}</strong>
          <Button asChild variant="outline" size="sm"><Link href={at({ month: shift(month, 1), show })}>Next month</Link></Button>
        </nav>
        {open ? <span className={MUTED}>Parents can book until {dateWords(card.closes)}.</span> : null}
        {aheadCard && today >= aheadCard.opens && today <= aheadCard.closes ? (
          <span className={MUTED}>
            Parents can book {nameOf(booking)} until {dateWords(aheadCard.closes)}. {aheadWaits.length ? <Link className="underline" href={at({ month: booking, show: "new" })}>{aheadWaits.length === 1 ? "1 child is" : `${aheadWaits.length} children are`} not booked yet</Link> : null}
          </span>
        ) : null}
        {/* each parent's own link goes in the email; the office writes it, tests it and sends it from Notices */}
        {open && unbooked > 1 && rights.includes("notices") ? <ActionLink kind="send" icon="email" small href={`/notices?care=${month}`}>Email the {unbooked} not booked</ActionLink> : null}
      </div>
      <FilterBar
        action={HERE} filters={[]} keep={{ month: month === now ? undefined : month }}
        segments={{ name: "show", label: "Show", value: show, all: { value: "", label: "All", count: found.length }, options: tags }}
        search={{ name: "q", value: q.q, placeholder: "Child's name" }}
      />
      <KeepRun said={show ? `${tags.find((t) => t.value === show)?.label}, ${nameOf(month)}` : ""} ids={[...new Set(rows.map((p) => p.family))]} />
      <section aria-label="Daycare, clubs, bus">
        {rows.length ? (
          <DataTable
            label="Daycare, clubs, bus" columns={columns} rows={rows} rowKey={(p) => p.key} wide actionsWidth="6rem"
            actions={(p) => {
              const say = p.stands === "new" || p.stands === "gone" ? "Book it" : "Change";
              return <Button asChild variant="outline" size="sm"><Link href={change(p)} aria-label={`${say}, ${p.name}`}>{say}</Link></Button>;
            }}
          />
        ) : <EmptyState>{places.length ? "Nobody matches." : `No daycare, club or bus place in ${monthWords(month)}.`}</EmptyState>}
        {yearly && (!show || show === "bus") ? (
          <p className="mt-[var(--space-3)]">
            {yearly.children === 1 ? "1 child has" : `${yearly.children} children have`} a transport fee for {yearly.year} with no month ({rs(yearly.sum)}) and {yearly.children === 1 ? "is" : "are"} on no route.{" "}
            <Link className="underline" href={`/fees?year=${encodeURIComponent(yearly.year)}&service=transport`}>See them in Fees</Link>
          </p>
        ) : null}
      </section>
    </Screen>
  );
}
