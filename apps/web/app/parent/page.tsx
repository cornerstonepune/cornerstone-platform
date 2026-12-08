import Link from "@/components/link";
import { BareFrame } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { Notice } from "@/components/parts";
import { PaidSplit } from "@/components/share-bar";
import { ServiceChip } from "@/components/service-chip";
import { StatusChip } from "@/components/status-chip";
import { WeekStrip } from "@/components/week-strip";
import { rupees } from "@/lib/money-format";
import { maskedPhone, parentPage } from "@/lib/parent-session";
import type { Column } from "@/lib/ux-rules";
import { signOutParent } from "./actions";
import { parentCareDays, parentCareStatus, parentHome, type CareStatus, type SentRequest } from "./data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const day = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString("en-GB", { ...opts, timeZone: "Asia/Kolkata" });
// absent_from / absent_to are plain dates ("YYYY-MM-DD"): read them as UTC so the zone cannot move the day
const plain = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** An absence's days in "What you sent" (ticket item 8): "absent 11 Jan" for one day (from = to), "absent 11 Jan–12 Jan"
 *  for more, each day by `plain`. */
function absentWords(from: string, to: string): string {
  return from === to ? `absent ${plain(from)}` : `absent ${plain(from)}–${plain(to)}`;
}

const SENT: Column<SentRequest>[] = [
  { key: "sent", label: "Sent", value: (r) => r.created_at, cell: (r) => day(r.created_at, { day: "numeric", month: "short" }) },
  {
    key: "about",
    label: "About",
    value: (r) => (r.child_first_name ?? "The family") + (r.kind === "absence" && r.absent_from && r.absent_to ? ` ${absentWords(r.absent_from, r.absent_to)}` : ""),
  },
  { key: "what", label: "What", value: (r) => r.body, cell: (r) => <span className="whitespace-pre-line">{r.body}</span> },
];

const SEND = [
  ["absence", "A child will be absent"],
  ["concern", "Raise a concern"],
  ["grievance", "Raise a grievance"],
] as const;

// SO-parent-home, /parent (drawing design/wireframes/SO-parent-home.html; ADR 0145, ADR 0147): the signed-in parent's own
// family only: the takeaway, Fees, Your children, Tell the school, What you sent. Phone first; no staff menu (BareFrame).
// Fees (ticket item 7): a balance below nought is the family's credit: that row reads "In credit" (in place of "Balance")
// with `rupees(-balance)`, never a negative amount; the "paid up" chip stays. `signOutParent` is left as it is.
// The Balance row's chip (#1100, Nimish 7 Dec), exactly one of: due now > 0 → "<rupees(dueNow)> due now" (toCheck);
// else balance > 0 → "not due yet" (a grey `quiet` state of STATES, with `words`); else → "paid up" (approved).
export default async function ParentHomePage({ searchParams }: Props) {
  const q = await searchParams;
  const me = await parentPage();
  const { children, account, sent } = await parentHome(me.id);
  // next month's booking link: the school's today is Indian time; the window is the database's
  const [y, m] = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).split("-").map(Number);
  const next = new Date(Date.UTC(y, m, 1));
  const nextYm = next.toISOString().slice(0, 7);
  const nextName = next.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
  const thisYm = `${y}-${String(m).padStart(2, "0")}`;
  const thisName = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
  const byChild = (rows: CareStatus[]) => new Map(rows.map((c) => [c.child_id, c]));
  const [thisCare, nextCare] = [byChild(await parentCareStatus(me.id, `${thisYm}-01`)), byChild(await parentCareStatus(me.id, `${nextYm}-01`))];
  const [thisDays, nextDays] = [await parentCareDays(me.id, `${thisYm}-01`), await parentCareDays(me.id, `${nextYm}-01`)];
  const live = (c?: CareStatus) => c?.status === "booked";
  const familyBooks = [...thisCare.values(), ...nextCare.values()].some(live);
  const closes = [...nextCare.values()].find((c) => c.open)?.closes_on;
  const PAID = { paid: ["approved", "Paid"], checking: ["waiting", "Checking"], not_paid: ["feeOverdue", "Not paid"] } as const;
  const dueNow = Number(account?.due_now ?? 0);
  const balance = Number(account?.balance ?? 0);
  // the paid split: paid is green; what remains is red when due now, amber when the next payment is within a week, quiet otherwise
  const owed = Number(account?.owed ?? 0);
  const soon = account?.next_due ? (new Date(account.next_due).getTime() - new Date().getTime()) / 864e5 <= 7 : false;
  const rest = dueNow > 0 ? "act" : balance > 0 && soon ? "wait" : "quiet";

  return (
    <BareFrame view={me}>
      <div className="mb-4 flex items-center justify-between gap-3 text-[length:var(--text-label)] text-[var(--ink-muted)]">
        <p>Signed in as {maskedPhone(me.phone)}</p>
        <form action={signOutParent}>
          <button type="submit" className="underline">
            Sign out
          </button>
        </form>
      </div>
      <h1 className="text-[length:var(--text-title-page)] leading-tight">{children[0] ? `${children[0].last_name} family` : "Your family"}</h1>
      {account ? (
        <p className="mt-2 mb-4">
          {dueNow > 0 ? `${rupees(dueNow)} is due now.` : "Nothing is due now. Thank you."}
          {account.next_due ? ` The next payment, ${rupees(account.next_amount ?? 0)}, is due on ${day(account.next_due, { day: "numeric", month: "long", year: "numeric" })}.` : ""}
        </p>
      ) : null}
      {q.sent === "1" ? <Notice tone="neem">Sent. The school will answer you on WhatsApp.</Notice> : null}

      {account ? (
        <section aria-label="Fees" className="mb-4">
          <h2 className="mb-1 text-[length:var(--text-label)]">Fees</h2>
          <PaidSplit paid={rupees(account.paid)} remaining={rupees(Math.max(balance, 0))} share={owed > 0 ? (Number(account.paid) / owed) * 100 : 100} rest={rest} />
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt>Owed</dt>
            <dd className="text-right">{rupees(account.owed)}</dd>
            <dt>Paid</dt>
            <dd className="text-right">{rupees(account.paid)}</dd>
            <dt>{balance < 0 ? "In credit" : "Balance"}</dt>
            <dd className="text-right">
              {rupees(balance < 0 ? -balance : balance)}
              {dueNow > 0 ? (
                <>
                  {" "}
                  <StatusChip state="toCheck" words={`${rupees(dueNow)} due now`} compact />
                </>
              ) : balance > 0 ? (
                <>
                  {" "}
                  <StatusChip state="notYet" words="not due yet" compact />
                </>
              ) : (
                <>
                  {" "}
                  <StatusChip state="approved" words="paid up" compact />
                </>
              )}
            </dd>
          </dl>
          <p className="mt-1">
            <Link href="/parent/receipts" className="underline">
              Receipts
            </Link>
          </p>
        </section>
      ) : null}

      <section aria-label="Your children" className="mb-4">
        <h2 className="mb-1 text-[length:var(--text-label)]">Your children</h2>
        <div className="grid gap-3">
          {children.map((c) => {
            const [t, n] = [thisCare.get(c.child_id), nextCare.get(c.child_id)];
            const books = live(t) || live(n);
            const notPaid = [t, n].some((x) => live(x) && x?.paid === "not_paid");
            return (
              <section key={c.child_id} aria-label={`${c.first_name} ${c.last_name}`}>
                <h3>
                  {c.first_name} {c.last_name}
                  {t?.grade ?? n?.grade ? (
                    <>
                      {" "}
                      <ServiceChip service="school" label={(t?.grade ?? n?.grade) as string} />
                    </>
                  ) : null}
                </h3>
                {books ? (
                  <ul className="grid gap-1">
                    {(
                      [
                        [thisName, t, thisDays.get(c.child_id)],
                        [nextName, n, nextDays.get(c.child_id)],
                      ] as const
                    ).map(([name, x, days]) => {
                      const [state, words] = live(x) && x?.paid ? PAID[x.paid] : (["notYet", "Not booked"] as const);
                      return (
                        <li key={name} className="flex flex-wrap items-center gap-x-[var(--space-2)] gap-y-[var(--space-1)]">
                          <ServiceChip service="daycare" />
                          <strong>{name}</strong>
                          {live(x) ? <span>{`${x?.campus} · ${Number(x?.hours_a_day)} h a day`}</span> : null}
                          {live(x) && days ? <WeekStrip days={days} /> : null}
                          {live(x) ? <span className="num">{rupees(Number(x?.fee))}</span> : null}
                          <span className="ml-auto"><StatusChip state={state} words={words} compact /></span>
                        </li>
                      );
                    })}
                  </ul>
                ) : familyBooks ? (
                  <p className="text-[var(--ink-muted)]">No daycare.</p>
                ) : n?.open ? (
                  <p className="text-[var(--ink-muted)]">Daycare and after-school clubs are open for {nextName}.</p>
                ) : null}
                {notPaid ? (
                  <p>
                    <Link href="/parent/pay" className="underline">
                      Pay
                    </Link>
                  </p>
                ) : null}
                {n?.open ? (
                  <p>
                    <Link href={`/parent/care/${nextYm}/${c.child_id}`} className="underline">
                      {live(n) ? "Change" : "Book"} {nextName}
                    </Link>
                  </p>
                ) : null}
                <p>
                  <Link href="/parent/care/clubs" className="underline">
                    Clubs
                  </Link>
                </p>
              </section>
            );
          })}
        </div>
        {closes ? <p className="mt-2 text-[var(--ink-muted)]">{nextName} bookings close on {plain(closes)}.</p> : null}
      </section>

      <section aria-label="Tell the school" className="mb-4">
        <h2 className="mb-1 text-[length:var(--text-label)]">Tell the school</h2>
        <ul className="grid gap-1">
          {SEND.map(([kind, words]) => (
            <li key={kind}>
              <Link href={`/parent/send?kind=${kind}`} className="underline">
                {words}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="What you sent">
        <h2 className="mb-1 text-[length:var(--text-label)]">What you sent</h2>
        {sent.length === 0 ? (
          <p className="text-[var(--ink-muted)]">You have not sent anything yet.</p>
        ) : (
          <DataTable label="What you sent, by date" columns={SENT} rows={sent} rowKey={(r) => r.id} more={{ page: Number(q.page) || 1, href: (n: number) => `/parent?page=${n}` }} />
        )}
      </section>
    </BareFrame>
  );
}
