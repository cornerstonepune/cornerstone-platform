import Link from "@/components/link";
import { Card } from "@/components/cards";
import { KindTile } from "@/components/kind-tile";
import { NoticeLine } from "@/components/notice-line";
import { ParentFrame } from "@/components/parent-frame";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/parts";
import { ParentLessons } from "@/components/parent-lessons";
import { PaidSplit } from "@/components/share-bar";
import { ServiceChip } from "@/components/service-chip";
import { StatusChip } from "@/components/status-chip";
import { rupees } from "@/lib/money-format";
import { parentPage } from "@/lib/parent-session";
import { addDays, schoolWeekOf, tally, weekdayName } from "@/lib/parent-week";
import { dayIn, schoolZone } from "@/lib/school-clock";
import { subjectLooks } from "@/lib/subject-looks";
import { parentCareStatus, parentDays, parentHome, parentNotices, parentWeek, type CareStatus, type SentRequest, type WeekLesson } from "./data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const day = (iso: string, opts: Intl.DateTimeFormatOptions, zone: string) => new Date(iso).toLocaleDateString("en-GB", { ...opts, timeZone: zone });
// absent_from / absent_to are plain dates ("YYYY-MM-DD"): read them as UTC so the zone cannot move the day
const plain = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** An absence's days in "What you sent" (ticket item 8): "absent 11 Jan" for one day (from = to), "absent 11 Jan–12 Jan"
 *  for more, each day by `plain`. */
function absentWords(from: string, to: string): string {
  return from === to ? `absent ${plain(from)}` : `absent ${plain(from)}–${plain(to)}`;
}

/** One line of "What you sent": who it is about (an absence adds its days), e.g. "Arjun absent 11 Jan–12 Jan". */
const about = (r: SentRequest) => (r.child_first_name ?? "The family") + (r.kind === "absence" && r.absent_from && r.absent_to ? ` ${absentWords(r.absent_from, r.absent_to)}` : "");

const SEND = [
  ["absence", "A child will be absent"],
  ["concern", "Raise a concern"],
  ["grievance", "Raise a grievance"],
] as const;

// SO-parent-home, /parent (ADR 0145, 0147, 0190): the signed-in parent's own family only, in the parent frame (ParentFrame): a greeting, the shown
// child, then cards of one job each: Fees, Your children, What you sent (with the three forms). Desktop up to three columns, phone one.
// Fees (ticket item 7): a balance below nought is the family's credit: that row reads "In credit" (in place of "Balance")
// with `rupees(-balance)`, never a negative amount; the "paid up" chip stays. `signOutParent` is left as it is.
// The Balance row's chip (#1100, Nimish 7 Dec), exactly one of: due now > 0 → "<rupees(dueNow)> due now" (toCheck);
// else balance > 0 → "not due yet" (a grey `quiet` state of STATES, with `words`); else → "paid up" (approved).
export default async function ParentHomePage({ searchParams }: Props) {
  const q = await searchParams;
  const me = await parentPage();
  const { children, account, sent } = await parentHome(me.id);
  // the shown child: ?child=<id> when it is one of the family's, else the first
  const shown = children.find((c) => c.child_id === q.child) ?? children[0];
  const zone = await schoolZone();
  const hour = Number(new Date().toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: zone })) % 24;
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  // next month's booking link: the school's today is on the school's clock; the window is the database's
  const today = dayIn(zone, new Date());
  const [y, m] = today.split("-").map(Number);
  const next = new Date(Date.UTC(y, m, 1));
  const nextYm = next.toISOString().slice(0, 7);
  const nextName = next.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
  const thisYm = `${y}-${String(m).padStart(2, "0")}`;
  const thisName = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
  const byChild = (rows: CareStatus[]) => new Map(rows.map((c) => [c.child_id, c]));
  const [thisCare, nextCare] = [byChild(await parentCareStatus(me.id, `${thisYm}-01`)), byChild(await parentCareStatus(me.id, `${nextYm}-01`))];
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

  const gradeOf = (id: string) => thisCare.get(id)?.grade ?? nextCare.get(id)?.grade;
  const grade = shown ? gradeOf(shown.child_id) : null;

  // Tomorrow (ADR 0192): the next school day's first three lessons, and this month's days in: each only when the school has them
  const ahead = async (): Promise<WeekLesson[]> => {
    if (!shown) return [];
    const after = (await parentWeek(me.id, shown.child_id, schoolWeekOf(today))).filter((l) => l.on_date > today);
    return after.length ? after : (await parentWeek(me.id, shown.child_id, addDays(schoolWeekOf(today), 7))).filter((l) => l.on_date > today);
  };
  const [coming, marked, notices] = await Promise.all([ahead(), shown ? parentDays(me.id, shown.child_id, `${today.slice(0, 7)}-01`, today) : [], parentNotices(me.id)]);
  const nextDay = coming[0]?.on_date;
  const month = tally(marked);

  return (
    <ParentFrame me={me} child={q.child}>
      <h1 className="text-[length:var(--text-title-page)] leading-tight">{children[0] ? `${hello}, ${children[0].last_name} family` : "Your family"}</h1>
      {shown ? <p className="text-[var(--ink-muted)]">{shown.first_name} {shown.last_name}{grade ? ` · ${grade}` : ""}</p> : null}
      {account ? (
        <p className="mt-[var(--space-2)]">
          {dueNow > 0 ? `${rupees(dueNow)} is due now.` : "Nothing is due now. Thank you."}
          {account.next_due ? ` Next, ${rupees(account.next_amount ?? 0)} on ${day(account.next_due, { day: "numeric", month: "short" }, zone)}.` : ""}
        </p>
      ) : null}
      {month.marked ? (
        <p className="mt-[var(--space-1)]">
          <Link href={`/parent/progress?${new URLSearchParams(shown ? { child: shown.child_id } : {})}`} className="underline">
            {month.in} of {month.marked} days in this month
          </Link>
        </p>
      ) : null}
      {q.sent === "1" ? <Notice tone="neem">Sent. The school will answer you on WhatsApp.</Notice> : null}

      <div className="mt-[var(--space-4)] grid items-start gap-[var(--space-3)] md:grid-cols-2 lg:grid-cols-3">
        {nextDay ? (
          <Card>
            <h2 className="flex items-center gap-[var(--space-2)] text-[length:var(--text-title-small)]">
              <KindTile kind="assessment" icon="week" />
              {nextDay === addDays(today, 1) ? "Tomorrow" : weekdayName(nextDay, "long")}
            </h2>
            <section aria-label="Tomorrow">
              <ParentLessons label="Next school day's lessons" lessons={coming.filter((l) => l.on_date === nextDay)} limit={3} looks={await subjectLooks()} />
              <Link href={`/parent/timetable?${new URLSearchParams({ ...(shown ? { child: shown.child_id } : {}), day: nextDay })}`} className="underline">
                Timetable
              </Link>
            </section>
          </Card>
        ) : null}
        {notices.length ? (
          <Card>
            <h2 className="flex items-center gap-[var(--space-2)] text-[length:var(--text-title-small)]">
              <KindTile kind="activity" icon="notices" />
              From the school
            </h2>
            <section aria-label="From the school" className="grid gap-[var(--space-3)]">
              <ul className="grid gap-[var(--space-3)]">
                {notices.slice(0, 3).map((n) => (
                  <NoticeLine key={n.id} n={n} />
                ))}
              </ul>
              <Link href={`/parent/notices?${new URLSearchParams(shown ? { child: shown.child_id } : {})}`} className="underline">
                See all
              </Link>
            </section>
          </Card>
        ) : null}
        {account ? (
          <Card>
            <h2 className="flex items-center gap-[var(--space-2)] text-[length:var(--text-title-small)]">
              <KindTile kind="assessment" icon="money" />
              Fees
            </h2>
            <section aria-label="Fees" className="grid gap-[var(--space-2)]">
              <PaidSplit paid={rupees(account.paid)} remaining={rupees(Math.max(balance, 0))} share={owed > 0 ? (Number(account.paid) / owed) * 100 : 100} rest={rest} />
              <dl className="grid grid-cols-[auto_1fr] gap-x-[var(--space-4)] gap-y-[var(--space-1)]">
                <dt>Owed</dt>
                <dd className="text-right">{rupees(account.owed)}</dd>
                <dt>Paid</dt>
                <dd className="text-right">{rupees(account.paid)}</dd>
                <dt>{balance < 0 ? "In credit" : "Balance"}</dt>
                <dd className="text-right">
                  {rupees(balance < 0 ? -balance : balance)}{" "}
                  {dueNow > 0 ? (
                    <StatusChip state="toCheck" words={`${rupees(dueNow)} due now`} compact />
                  ) : balance > 0 ? (
                    <StatusChip state="notYet" words="not due yet" compact />
                  ) : (
                    <StatusChip state="approved" words="paid up" compact />
                  )}
                </dd>
              </dl>
              <div className="flex flex-wrap items-center gap-[var(--space-3)]">
                {balance > 0 ? (
                  <Button asChild>
                    <Link href="/parent/pay">Pay</Link>
                  </Button>
                ) : null}
                <Link href="/parent/receipts" className="underline">
                  Receipts
                </Link>
              </div>
            </section>
          </Card>
        ) : null}

        <Card>
          <h2 className="flex items-center gap-[var(--space-2)] text-[length:var(--text-title-small)]">
            <KindTile kind="child" />
            Your children
          </h2>
          <section aria-label="Your children" className="grid gap-[var(--space-3)]">
            {children.map((c) => {
              const [t, n] = [thisCare.get(c.child_id), nextCare.get(c.child_id)];
              const books = live(t) || live(n);
              const notPaid = [t, n].some((x) => live(x) && x?.paid === "not_paid");
              return (
                <section key={c.child_id} aria-label={`${c.first_name} ${c.last_name}`} className="grid gap-[var(--space-1)]">
                  <h3>
                    {c.first_name} {c.last_name}
                    {gradeOf(c.child_id) ? (
                      <>
                        {" "}
                        <ServiceChip service="school" label={gradeOf(c.child_id) as string} />
                      </>
                    ) : null}
                  </h3>
                  {books ? (
                    <ul className="grid gap-[var(--space-1)]">
                      {(
                        [
                          [thisName, t],
                          [nextName, n],
                        ] as const
                      ).map(([name, x]) => {
                        const [state, words] = live(x) && x?.paid ? PAID[x.paid] : (["notYet", "Not booked"] as const);
                        return (
                          <li key={name} className="flex flex-wrap items-center gap-x-[var(--space-2)] gap-y-[var(--space-1)]">
                            <ServiceChip service="daycare" />
                            <strong>{name}</strong>
                            {live(x) ? <span>{`${x?.campus} · ${Number(x?.hours_a_day)} h a day`}</span> : null}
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
                  <p className="flex flex-wrap gap-x-[var(--space-3)]">
                    {notPaid ? (
                      <Link href="/parent/pay" className="underline">
                        Pay
                      </Link>
                    ) : null}
                    {n?.open ? (
                      <Link href={`/parent/care/${nextYm}/${c.child_id}`} className="underline">
                        {live(n) ? "Change" : "Book"} {nextName}
                      </Link>
                    ) : null}
                    <Link href="/parent/care/clubs" className="underline">
                      Clubs
                    </Link>
                  </p>
                </section>
              );
            })}
            {closes ? <p className="text-[var(--ink-muted)]">{nextName} bookings close on {plain(closes)}.</p> : null}
          </section>
        </Card>

        <Card>
          <h2 className="flex items-center gap-[var(--space-2)] text-[length:var(--text-title-small)]">
            <KindTile kind="note" icon="send" />
            What you sent
          </h2>
          <section aria-label="What you sent" className="grid gap-[var(--space-2)]">
            {sent.length === 0 ? (
              <p className="text-[var(--ink-muted)]">You have not sent anything yet.</p>
            ) : (
              <ul className="grid gap-[var(--space-2)]">
                {sent.slice(0, 3).map((r) => (
                  <li key={r.id} className="grid gap-[var(--space-1)] border-t border-[var(--line)] pt-[var(--space-2)] first:border-t-0 first:pt-0">
                    <span className="flex items-center justify-between gap-[var(--space-2)] text-[length:var(--text-label)] text-[var(--ink-muted)]">
                      <strong className="text-[var(--ink)]">{about(r)}</strong>
                      {day(r.created_at, { day: "numeric", month: "short" }, zone)}
                    </span>
                    <span className="whitespace-pre-line">{r.body}</span>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/parent/messages" className="underline">
              See all
            </Link>
          </section>
          <Button asChild>
            <Link href="/parent/send?kind=concern">Ask the school</Link>
          </Button>
          <ul className="flex flex-wrap gap-x-[var(--space-3)] gap-y-[var(--space-1)]">
            {SEND.map(([kind, words]) => (
              <li key={kind}>
                <Link href={`/parent/send?kind=${kind}`} className="underline">
                  {words}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </ParentFrame>
  );
}
