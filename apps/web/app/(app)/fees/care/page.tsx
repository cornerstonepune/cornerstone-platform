import { requireRight } from "@/lib/rights";
import { Screen } from "@/components/app-frame";
import { Avatar } from "@/components/avatar";
import { Crumbs } from "@/components/crumbs";
import { DataTable } from "@/components/data-table";
import { DetailPanel, parseOpen } from "@/components/detail-panel";
import { EntityLink } from "@/components/entity-link";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { StatTiles, type Stat } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { EngineDown, ENGINE_RESTARTING } from "@/lib/engine";
import { COVERS_WORDS, type Covers } from "@/lib/fee-services";
import { dayWords } from "@/lib/money-claims";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { rs } from "../data";
import { BookingForms, bookingColumns, WaitingTable } from "./booking-parts";
import { ClubsTab } from "./clubs-tab";
import { decideClaim, saveRates } from "./actions";
import { bookings, claim, claimsToCheck, clubPlaces, nextMonth, rates, REFUSED, waitingForParents, type Claim, type Rate } from "./data";
import { inviteCard, tellFamilies } from "./tell";
import { TellTab } from "./tell-tab";
import { schoolToday } from "@/lib/school-clock";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/fees/care";
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const FOR = (r: Claim) => (r.covers && r.covers in COVERS_WORDS ? COVERS_WORDS[r.covers as Covers] : "All that is owed");
const TABS = [["claims", "Payments to check"], ["bookings", "Bookings"], ["clubs", "Clubs"], ["tell", "Tell parents"], ["rates", "Rates"]] as const;
const NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthWords = (m: string) => `${NAMES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const shift = (m: string, by: number) => {
  const n = Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1 + by;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
};
const SAID: Record<string, string> = { accepted: "Accepted.", joined: "Joined the club.", rejected: "Rejected.", booked: "Booking changed.", cancelled: "Booking cancelled.", rate: "Rate added.", window: "Booking window saved.", nolate: "No late fee due now." };

// SO-care, the office's desk (/fees/care, frames 8–9; ticket #1137): payments to check, the month's bookings, rates and
// the booking window. Office only: the 'everything' group, as the fee desk. Every number is the database's or the engine's.
export default async function CarePage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Daycare and clubs" />;
  if (!(await requireRight("care"))) return <NotYours what="Daycare and clubs" right />;
  const q = await searchParams;
  const queue = await claimsToCheck();
  // the page opens on what there is to do: the payments to check, else the month's bookings, never on an empty list (ADR 0295)
  const show = TABS.find(([k]) => k === q.show)?.[0] ?? (queue.length || q.claim || q.said || q.refused ? "claims" : "bookings");
  const month = q.month && MONTH.test(q.month) ? q.month : await nextMonth();
  const [open, card] = await Promise.all([q.claim ? claim(q.claim) : null, show === "claims" ? null : rates()]);
  const step = (card?.window?.step_minutes ?? 15) * 60; // the time inputs move in the booking window's steps
  let month_: Awaited<ReturnType<typeof bookings>> | null = null;
  let down: string | null = null;
  if (show === "bookings") {
    try {
      month_ = await bookings(month, me.email);
    } catch (e) {
      if (!(e instanceof EngineDown)) throw e;
      down = e.message || ENGINE_RESTARTING;
    }
  }
  const waiting = show === "bookings" || show === "clubs" ? await waitingForParents(month, me.email) : [];
  const places = show === "clubs" ? await clubPlaces(month, me.email) : null;
  // Tell parents makes sign-in links, so it needs the families right as the family page's own button does
  const mayTell = (show === "tell" || show === "bookings") && Boolean(await requireRight("families"));
  const invite = mayTell ? await inviteCard(month) : null;
  const tell = invite && show === "tell" ? await tellFamilies(month, invite.opens, me.email) : null;
  const said = q.said === "late" ? `Late fee ${rs(String(Number(q.charged) || 0))} charged.` : q.said ? SAID[q.said] : undefined;
  const refused = q.refused ? REFUSED[q.refused] : undefined;
  const page = Math.max(1, Number(q.page) || 1);
  const keep = (extra: Record<string, string | undefined>) => {
    const s = new URLSearchParams(Object.entries(extra).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return s.size ? `${HERE}?${s}` : HERE;
  };

  const claimColumns: Column<Claim>[] = [
    {
      key: "family", width: "16rem", label: "Family", keep: true, value: (r) => r.parent,
      cell: (r) => (
        <span className="flex items-center gap-[var(--space-2)]">
          <Avatar name={r.parent} />
          <span>
            <Link href={keep({ claim: r.id })}><EntityLink kind="family" id={r.familyId} inside>{r.parent}</EntityLink></Link>
            <span className={`${MUTED} block`}>Sent {dayWords(r.sent)}</span>
          </span>
        </span>
      ),
    },
    { key: "claimed", width: "7.5rem", label: "Claimed", keep: true, num: true, lead: true, value: (r) => r.amount, cell: (r) => rs(r.amount) },
    { key: "for", width: "9rem", label: "For", keep: true, value: (r) => FOR(r), cell: (r) => FOR(r) },
    {
      key: "owed", width: "9rem", label: "Owed now", keep: true, num: true, value: (r) => r.owedNow, cell: (r) => rs(r.owedNow),
    },
    {
      key: "chip",
      width: "10rem",
      label: "Check",
      keep: true,
      status: true,
      value: (r) => (r.usedBefore ? "ref used before" : r.gap),
      cell: (r) => {
        if (r.usedBefore) return <StatusChip state="toCheck" words="ref used before" />;
        const gap = Number(r.gap);
        return gap === 0 ? <StatusChip state="done" words="matches" /> : <StatusChip state="waiting" words={gap > 0 ? `${rs(r.gap)} short` : `${rs(r.gap.replace("-", ""))} over`} />;
      },
    },
  ];
  const today = await schoolToday();
  const rateColumns: Column<Rate>[] = [
    { key: "from_age", label: "From age (months)", keep: true, num: true, value: (r) => r.fromMonths },
    { key: "to_age", label: "To age (months)", keep: true, num: true, value: (r) => r.toMonths ?? "no upper age" },
    { key: "rupees", label: "₹ a month per daily hour", keep: true, num: true, value: (r) => r.rupees, cell: (r) => rs(r.rupees) },
    { key: "from", label: "From", keep: true, value: (r) => r.from, cell: (r) => monthWords(r.from) },
  ];

  const rows = month_?.rows ?? [];
  const chosen = parseOpen(q.open);
  const openRow = show === "bookings" && chosen?.kind === "child" ? rows.find((r) => r.childId === chosen.id) : undefined;
  const weeks = waiting.filter((r) => r.slots.length);
  const elsewhere = new Set(weeks.map((r) => r.childId)); // a child waiting for the parent is said once
  const notRebooked = (month_?.notRebooked ?? []).filter((n) => !elsewhere.has(n.id));
  const openWait = show === "bookings" && chosen?.kind === "child" && !openRow ? weeks.find((r) => r.childId === chosen.id) : undefined;
  const opened = openRow ?? openWait;
  const bookingAt = (id: string) => keep({ show: "bookings", month, page: page > 1 ? String(page) : undefined, open: `child:${id}` });
  const tab = (k: string, label: string) => (
    <Link key={k} href={keep({ show: k, month: k === "bookings" || k === "clubs" || k === "tell" ? month : undefined })} className="b-tab" aria-current={k === show ? "page" : undefined}>
      {label}
    </Link>
  );
  const field = (label: string, name: string, extra: Record<string, string | number | boolean | undefined> = {}) => (
    <label className="flex flex-col">
      <span className={MUTED}>{label}</span>
      <input name={name} required {...extra} />
    </label>
  );
  const w = card?.window;

  return (
    <Screen
      trail={<Crumbs parts={[{ label: "Fees", href: "/fees" }]} here="Daycare and clubs" />}
      stage=""
      title={`Daycare and clubs · ${monthWords(month)}`}
      purpose="Payments to check, the month's bookings, and the rates."
      panel={
        opened ? (
          <DetailPanel
            summary={{ title: "", stats: [] }}
            open={{
              key: `child:${opened.childId}`,
              kind: "child",
              title: opened.name,
              line: `${opened.campus} · ${monthWords(month)} · ${openRow ? openRow.week : "waits for the parent"}`,
              closeHref: keep({ show: "bookings", month, page: page > 1 ? String(page) : undefined }),
              lead: <BookingForms row={openRow ?? { ...openWait!, fromOn: null }} waits={!openRow} month={month} step={step} today={today} />,
              tabs: [],
            }}
          />
        ) : undefined
      }
    >
      {said ? <Notice tone="neem">{said}</Notice> : null}
      {refused ? <Notice tone="terracotta" alert>{refused}</Notice> : null}
      {down ? <Notice tone="terracotta" alert>{down}</Notice> : null}
      <StatTiles
        label="Daycare summary"
        stats={[
          { id: "check", line: "To check", n: queue.length, icon: "to-confirm", tone: queue.length ? "wait" : "quiet" },
          ...(month_
            ? ([
                { id: "booked", line: "Booked", n: rows.length, icon: "done", tone: "quiet" },
                { id: "waiting", line: "Waiting for the parent", n: weeks.length, icon: "to-confirm", tone: weeks.length ? "wait" : "quiet" },
                { id: "unpaid", line: "Not paid", n: rows.filter((r) => r.payment === "Not paid").length, icon: "late", tone: "quiet" },
                { id: "not-rebooked", line: "Not rebooked", n: notRebooked.length, icon: "fix-this", tone: "quiet" },
              ] satisfies Stat[])
            : []),
        ]}
      />
      <nav aria-label="Daycare" className="b-tabs my-[var(--space-3)]">
        {TABS.map(([k, label]) => tab(k, label))}
      </nav>

      {!q.show && show === "bookings" ? <section aria-label="Payments to check" className={`mb-[var(--space-2)] ${MUTED}`}>No payment waits to be checked.</section> : null}
      {show === "claims" ? (
        <>
          <section aria-label="Payments to check" className="mb-[var(--space-4)]">
            {queue.length ? <DataTable label="Payments to check" columns={claimColumns} rows={queue} rowKey={(r) => r.id} tone={(r) => (r.usedBefore ? "act" : Number(r.gap) === 0 ? "ok" : "wait")} more={{ page, href: (n: number) => keep({ claim: q.claim, page: String(n) }) }} /> : <EmptyState>No payments wait to be checked.</EmptyState>}
          </section>
          {q.claim ? (
            <section aria-label="Claim" className="mb-[var(--space-4)]">
              {open ? (
                <>
                  <h2 className="mb-[var(--space-2)] text-body"><EntityLink kind="family" id={open.familyId}>{open.parent}</EntityLink> · {rs(open.amount)}</h2>
                  <p>
                    <a href={`/fees/care/shot/${open.id}`} target="_blank" rel="noopener" className="underline">Open the parent&apos;s screenshot</a>
                  </p>
                  <p>Reference {open.reference} · {open.usedBefore ? "used before" : "not seen before"}</p>
                  <p>Paid on {dayWords(open.paidOn)} by the parent{open.relation ? ` (${open.relation})` : ""}</p>
                  <p>For {FOR(open).toLowerCase()}</p>
                  <p>Owed now {open.covers ? `for ${FOR(open).toLowerCase()} ` : ""}{rs(open.owedNow)}</p>
                  {open.status === "submitted" ? (
                    <div className="mt-[var(--space-3)] flex flex-wrap items-start gap-[var(--space-4)]">
                      <form action={decideClaim} className="flex flex-wrap items-end gap-[var(--space-2)]">
                        <input type="hidden" name="claim" value={open.id} />
                        <input type="hidden" name="accept" value="1" />
                        <label className="flex flex-col">
                          <span className={MUTED}>Amount the bank shows</span>
                          <input name="amount" inputMode="decimal" defaultValue={open.amount} />
                        </label>
                        {q.refused === "twin" ? (
                          <label className="flex items-center gap-[var(--space-2)]">
                            <input type="checkbox" name="shared" value="1" />
                            One transfer paid both families
                          </label>
                        ) : null}
                        <Button type="submit">Accept: record the amount shown</Button>
                      </form>
                      <form action={decideClaim} className="flex flex-wrap items-end gap-[var(--space-2)]">
                        <input type="hidden" name="claim" value={open.id} />
                        <input type="hidden" name="accept" value="0" />
                        <label className="flex flex-col">
                          <span className={MUTED}>Reason</span>
                          <textarea name="reason" rows={2} maxLength={300} placeholder="The parent reads this" />
                        </label>
                        <Button type="submit" variant="outline">Reject</Button>
                      </form>
                    </div>
                  ) : (
                    <p><strong>{open.status === "accepted" ? "Accepted" : `Rejected: ${open.reason ?? ""}`}</strong></p>
                  )}
                </>
              ) : (
                <p>That claim was not found.</p>
              )}
            </section>
          ) : null}
        </>
      ) : null}

      {show === "bookings" ? (
        <section aria-label="Bookings" className="mb-[var(--space-4)]">
          <nav aria-label="Month" className={`${MUTED} mb-[var(--space-2)] flex items-center gap-[var(--space-3)]`}>
            <Link href={keep({ show: "bookings", month: shift(month, -1) })}>Previous month</Link>
            <strong aria-current="page" className="text-[var(--ink)]">{monthWords(month)}</strong>
            <Link href={keep({ show: "bookings", month: shift(month, 1) })}>Next month</Link>
          </nav>
          {rows.length ? (
            <DataTable
              label="Bookings"
              columns={bookingColumns(month)}
              tone={(r) => (r.payment === "Paid" ? "ok" : r.payment === "Checking" ? "wait" : "act")}
              rows={rows}
              rowKey={(r) => r.childId}
              more={{ page, href: (n: number) => keep({ show: "bookings", month, page: String(n) }) }}
              selected={(r) => r.childId === openRow?.childId}
              actionsWidth="8rem"
              tableClass="words"
              actions={(r) => (
                <Button asChild variant="outline">
                  <Link href={bookingAt(r.childId)} scroll={false} aria-label={`Change booking of ${r.name}`}>
                    Change
                  </Link>
                </Button>
              )}
            />
          ) : down ? null : (
            <EmptyState>No booking for {monthWords(month)}.</EmptyState>
          )}
          {weeks.length ? <WaitingTable rows={weeks} href={bookingAt} selected={openWait?.childId} back={keep({ show: "bookings", month })} tell={invite && today <= invite.closes ? month : null} /> : null}
          {notRebooked.length ? (
            <ul className="mt-[var(--space-3)]">
              {notRebooked.map((n, i) => (
                <li key={i}><EntityLink kind="child" id={n.id}>{n.name}</EntityLink> · <StatusChip state="waiting" words="Not rebooked" /></li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {show === "clubs" && places ? (
        <ClubsTab places={places} waiting={waiting.filter((r) => r.clubs.length)} month={month} page={page} href={(extra) => keep({ show: "clubs", ...extra })} />
      ) : null}

      {show === "tell" && !mayTell ? <EmptyState>Sending links needs the Families right. Ask an owner to switch it on for you in Roles and access.</EmptyState> : null}
      {show === "tell" && tell && invite ? (
        <TellTab families={tell} card={invite} month={month} today={today} page={page} told={q.told === "yes" || q.told === "all" ? q.told : "no"} places={q.places === "yes" || q.places === "wait" || q.places === "no" ? q.places : ""} search={(q.q ?? "").trim().slice(0, 60)} href={(extra) => keep({ show: "tell", ...extra })} />
      ) : null}

      {show === "rates" && card ? (
        <section aria-label="Rates" className="mb-[var(--space-4)]">
          {card.rates.length ? <DataTable label="Rates" columns={rateColumns} rows={card.rates} rowKey={(r) => r.id} more={{ page, href: (n: number) => keep({ show: "rates", page: String(n) }) }} /> : <EmptyState>No rate is set.</EmptyState>}
          <form action={saveRates} aria-label="Add a rate" className="mt-[var(--space-4)] flex flex-wrap items-end gap-[var(--space-2)]">
            <h2 className="w-full text-body">Add a rate</h2>
            <input type="hidden" name="what" value="rate" />
            {field("From age (months)", "from_months", { inputMode: "numeric" })}
            {field("To age (months, empty: no upper age)", "to_months", { inputMode: "numeric", required: false })}
            {field("₹ a month per daily hour", "rupees", { inputMode: "decimal" })}
            {field("From month (YYYY-MM)", "from", { placeholder: "2027-01" })}
            <Button type="submit">Add a rate</Button>
          </form>
          {w ? (
            <form action={saveRates} aria-label="Booking window" className="mt-[var(--space-4)] flex flex-wrap items-end gap-[var(--space-2)]">
              <h2 className="w-full text-body">Booking window</h2>
              <input type="hidden" name="what" value="window" />
              {field("Opens on day (1–28) of the month before", "opens_on_day", { inputMode: "numeric", defaultValue: w.opens_on_day })}
              {field("Closes on day (1–28)", "closes_on_day", { inputMode: "numeric", defaultValue: w.closes_on_day })}
              {field("Opening hours from", "opens_at", { type: "time", defaultValue: w.opens_at })}
              {field("Opening hours to", "closes_at", { type: "time", defaultValue: w.closes_at })}
              {field("Booked in steps of (minutes)", "step_minutes", { inputMode: "numeric", defaultValue: w.step_minutes })}
              <Button type="submit">Save the window</Button>
            </form>
          ) : null}
        </section>
      ) : null}
    </Screen>
  );
}
