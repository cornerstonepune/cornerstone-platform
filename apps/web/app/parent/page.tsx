import { Fragment } from "react";
import Link from "@/components/link";
import { NoticeLine } from "@/components/notice-line";
import { ParentCard, ParentFrame, ParentHead } from "@/components/parent-frame";
import { Avatar } from "@/components/avatar";
import { CueRow, CueTile, ticketCue } from "@/components/cue";
import { Icon } from "@/lib/icons";
import { ParentGo, ParentGos } from "@/components/parent-go";
import { Notice } from "@/components/parts";
import { ActionLink } from "@/components/ui/action";
import { ParentLessons } from "@/components/parent-lessons";
import { PaidSplit } from "@/components/share-bar";
import { ServiceChip } from "@/components/service-chip";
import { StatusChip } from "@/components/status-chip";
import { rs } from "@/lib/money-format";
import { parentPage } from "@/lib/parent-session";
import { addDays, schoolWeekOf, tally, weekdayName } from "@/lib/parent-week";
import { dayIn, schoolZone } from "@/lib/school-clock";
import { subjectLooks } from "@/lib/subject-looks";
import { parentForm, stillToFill } from "@/lib/joining-form";
import { parentCareStatus, parentDays, parentHome, parentNotices, parentYears, parentWeek, type CareStatus, type SentRequest, type WeekLesson } from "./data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const day = (iso: string, opts: Intl.DateTimeFormatOptions, zone: string) => new Date(iso).toLocaleDateString("en-GB", { ...opts, timeZone: zone });
// absent_from / absent_to are plain dates ("YYYY-MM-DD"): read them as UTC so the zone cannot move the day
const plain = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).replace("Sept", "Sep");

/** An absence's days in "What you sent" (ticket item 8): "absent 11 Jan" for one day (from = to), "absent 11 Jan–12 Jan"
 *  for more, each day by `plain`. */
function absentWords(from: string, to: string): string {
  return from === to ? `absent ${plain(from)}` : `absent ${plain(from)}–${plain(to)}`;
}

/** One line of "What you sent": who it is about (an absence adds its days), e.g. "Arjun absent 11 Jan–12 Jan". */
const about = (r: SentRequest) => (r.child_first_name ?? "The family") + (r.kind === "absence" && r.absent_from && r.absent_to ? ` ${absentWords(r.absent_from, r.absent_to)}` : "");

const SEND = [
  ["absence", "A child will be absent"],
  ["grievance", "Raise a grievance"],
] as const;

// SO-parent-home, /parent (ADR 0145, 0147, 0190; restyled to the one kit, ADR 0213 B4): the signed-in parent's own family only, in the parent
// frame: the greeting as the title, one line of what is first, then boxes of one job each, Fees first (what is due is the first thing a parent
// needs): Fees, Tomorrow, From the school, Your children, What you sent. Two columns on a computer, one on a phone; a box with nothing in it
// is left out, never shown empty, except Fees, Your children and What you sent, which always have a next step.
// Fees says one thing about money, in one place (#B4: Home once said "Nothing is due now" in the head beside "Remaining ₹3,21,750" in the
// box): what is due now, or "Nothing is due now. Thank you." with the next payment, then the year's bar and the three figures.
// Fees (ticket item 7): a balance below nought is the family's credit: that row reads "In credit" (in place of "Balance")
// with `rs(-balance)`, never a negative amount; the "paid up" chip stays. `signOutParent` is left as it is.
// The Balance row's chip (#1100, Nimish 7 Dec), exactly one of: due now > 0 → "due now" (toCheck; the amount is said once, above: ADR 0271);
// else balance > 0 → "not due yet" (a grey `quiet` state of STATES, with `words`); else → "paid up" (approved).
export default async function ParentHomePage({ searchParams }: Props) {
  const q = await searchParams;
  const me = await parentPage();
  const [{ children, account, sent, family }, years] = await Promise.all([parentHome(me.id), parentYears(me.id)]);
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

  // the page's one line says the one thing about money, so the Fees box below never contradicts it (#B4)
  const firstLine = account
    ? dueNow > 0
      ? "A fee payment is due now."
      : "Nothing is due now. Thank you."
    : shown
      ? `${shown.first_name}${grade ? `, ${grade}` : ""}: the week, fees and news.`
      : "Your family's week, fees and news.";
  const looks = await subjectLooks();
  // the joining form (ADR 0234): each child whose form the school asked for and nobody has signed yet, first thing on the page
  const forms = (await Promise.all(children.map(async (c) => ({ c, f: await parentForm(me.id, c.child_id) })))).filter((x) => x.f?.asked && !x.f.signedAt);

  return (
    <ParentFrame me={me} child={q.child}>
      <ParentHead title="Home" line={`${family ? `${hello}, ${family} family.` : `${hello}.`} ${firstLine}`} />
      {q.sent === "1" ? <Notice tone="neem">Sent. The school will answer you on WhatsApp.</Notice> : null}
      {forms.map(({ c, f }) => (
        <section key={c.child_id} aria-label={`${c.first_name}'s onboarding form`} data-joining-form className="card mt-[var(--space-3)] flex flex-wrap items-center gap-[var(--space-3)]">
          <CueTile cue="document" big quiet />
          <div className="grid min-w-0 flex-1 gap-[var(--space-1)]">
            <h2 className="text-[length:var(--text-title-section)] font-semibold">{c.first_name}&apos;s joining form</h2>
            <p className="text-[var(--ink-muted)]">
              {f && stillToFill(f).length
                ? `Health, emergency contacts and a little about ${c.first_name}, so the school is ready. ${stillToFill(f).length} of ${f.questions.parts.filter((p) => !p.optional).length} parts to fill; you can stop and come back.`
                : "Every part is filled. It only needs your signature."}
            </p>
          </div>
          <ActionLink kind="sign" primary href={`/parent/joining?child=${c.child_id}`}>
            {f && Object.keys(f.parts).length ? "Continue" : "Fill the form"}
          </ActionLink>
        </section>
      ))}

      {/* two stacks on a computer (money and the children; then the week, news and messages), so a short box never leaves a hole */}
      <div className="mt-[var(--space-3)] grid items-start gap-[var(--space-3)] md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="grid content-start gap-[var(--space-3)]">
          {account ? (
            <ParentCard title="Fees" cue="fees">
              <p className="text-[length:var(--text-figure)] font-semibold">
              {dueNow > 0 ? (
                <>
                  <span className="num">{rs(dueNow)}</span> to pay now
                </>
              ) : balance < 0 ? (
                "You have paid ahead. Thank you."
              ) : balance === 0 && owed <= 0 ? (
                // no fee raised yet is not "all paid" (17 Dec audit: a family with ₹0 for the year read "All paid for the year")
                "No fees raised yet."
              ) : balance === 0 ? (
                "All paid. Thank you."
              ) : account.next_due ? (
                <>
                  Next payment <span className="num">{rs(account.next_amount ?? 0)}</span> on {day(account.next_due, { day: "numeric", month: "long" }, zone)}
                </>
              ) : (
                <>
                  <span className="num">{rs(balance)}</span> still to pay
                </>
              )}
            </p>
            {dueNow > 0 && account.next_due ? (
              <p className="text-[var(--ink-muted)]">
                Then <span className="num">{rs(account.next_amount ?? 0)}</span> on {day(account.next_due, { day: "numeric", month: "long" }, zone)}.
              </p>
            ) : null}
            {owed <= 0 ? null : <PaidSplit paid={rs(account.paid)} remainingWords="Still to pay" remaining={rs(Math.max(balance, 0))} share={owed > 0 ? (Number(account.paid) / owed) * 100 : 100} rest={rest} />}
              <dl className="grid grid-cols-[auto_1fr] gap-x-[var(--space-4)] gap-y-[var(--space-1)] border-t border-[var(--line)] pt-[var(--space-2)]">
                {/* each fee year on its own line: two years are never added up as "the year" (live review, 17-18 Dec) */}
                {years.map((y) => (
                  <Fragment key={y.year_label}>
                    <dt className="text-[var(--ink-muted)]">{`Fees ${y.year_label}`}</dt>
                    <dd className="num text-right">
                      {rs(y.paid)} <span className="text-[var(--ink-muted)]">paid of</span> {rs(y.owed)}
                    </dd>
                  </Fragment>
                ))}
                <dt className="text-[var(--ink-muted)]">{balance < 0 ? "In credit" : "Balance"}</dt>
                <dd className="flex flex-wrap items-center justify-end gap-[var(--space-1)] text-right">
                  {dueNow > 0 ? (
                    <StatusChip state="toCheck" words="due now" compact />
                  ) : balance > 0 ? (
                    <StatusChip state="notYet" words="not due yet" compact />
                  ) : (
                    <StatusChip state="approved" words="paid up" compact />
                  )}
                  {/* money still owed already shows as "Still to pay" in the bar above: the row carries only its state (live review 18 Dec) */}
                  {owed > 0 && balance > 0 ? null : <span className="num">{rs(balance < 0 ? -balance : balance)}</span>}
                </dd>
              </dl>
              <div className="flex flex-wrap items-center gap-[var(--space-3)] pt-[var(--space-1)]">
                {balance > 0 ? (
                  <ActionLink kind="pay" href="/parent/pay" primary={dueNow > 0}>
                    {dueNow > 0 ? "Pay now" : "Pay"}
                  </ActionLink>
                ) : null}
                <ParentGo cue="receipt" href="/parent/receipts">
                  Receipts
                </ParentGo>
              </div>
            </ParentCard>
          ) : null}

          <ParentCard title="Your children" cue="classChat">
            <div className="grid gap-[var(--space-3)]">
              {children.map((c) => {
                const [t, n] = [thisCare.get(c.child_id), nextCare.get(c.child_id)];
                // last month's week waits for the parent's yes (ADR 0282)
                const waits = Boolean(n?.open && (n.status === "proposed" || (n.status === null && live(t))));
                const books = live(t) || live(n) || waits;
                const notPaid = [t, n].some((x) => live(x) && x?.paid === "not_paid");
                const isShown = shown?.child_id === c.child_id;
                return (
                  <section key={c.child_id} aria-label={`${c.first_name} ${c.last_name}`} className="grid gap-[var(--space-1)] border-t border-[var(--line)] pt-[var(--space-2)] first:border-t-0 first:pt-0">
                    <h3 className="flex flex-wrap items-center gap-[var(--space-2)] font-semibold">
                      <Avatar name={`${c.first_name} ${c.last_name}`} />
                      {c.first_name} {c.last_name}
                      {gradeOf(c.child_id) ? <ServiceChip service="school" label={gradeOf(c.child_id) as string} /> : null}
                    </h3>
                    {isShown && month.marked ? (
                      <p>
                        <Link href={`/parent/progress?${new URLSearchParams({ child: c.child_id })}`} className="inline-flex min-h-[var(--tap)] items-center gap-[var(--space-1)] font-semibold text-[var(--state-ok)]">
                          <Icon name="register" size={18} />
                          {month.in} of {month.marked} days in this month
                        </Link>
                      </p>
                    ) : null}
                    {books ? (
                      <ul className="grid gap-[var(--space-1)]">
                        {(
                          [
                            [thisName, t],
                            [nextName, n],
                          ] as const
                        ).map(([name, x]) => {
                          const [state, words] = live(x) && x?.paid ? PAID[x.paid] : x === n && waits ? (["waiting", "Not booked yet"] as const) : (["notYet", "Not booked"] as const);
                          return (
                            <li key={name} className="flex flex-wrap items-center gap-x-[var(--space-2)] gap-y-[var(--space-1)]">
                              <ServiceChip service="daycare" />
                              <strong>{name}</strong>
                              {live(x) ? <span className="text-[var(--ink-muted)]">{`${x?.campus} · ${Number(x?.hours_a_day)} h a day`}</span> : null}
                              {live(x) ? <span className="num">{rs(Number(x?.fee))}</span> : null}
                              <span className="ml-auto"><StatusChip state={state} words={words} compact /></span>
                            </li>
                          );
                        })}
                      </ul>
                    ) : familyBooks ? (
                      <p className="text-[var(--ink-muted)]">No daycare.</p>
                    ) : null}
                    <ParentGos>
                      {notPaid ? (
                        <ParentGo cue="fees" href="/parent/pay">
                          Pay
                        </ParentGo>
                      ) : null}
                      {n?.open ? (
                        <ParentGo cue="daycare" href={`/parent/care/${nextYm}/${c.child_id}`}>
                          {`${live(n) ? "Change" : "Book"} ${nextName}`}
                        </ParentGo>
                      ) : null}
                      <ParentGo cue="club" href="/parent/care/clubs">
                        Clubs
                      </ParentGo>
                    </ParentGos>
                  </section>
                );
              })}
              {/* said once for the family, not under every child (17 Dec audit) */}
              {!familyBooks && children.some((c) => nextCare.get(c.child_id)?.open) ? <p className="text-[var(--ink-muted)]">Daycare and after-school clubs are open for {nextName}.</p> : null}
              {closes ? <p className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">{nextName} bookings close on {plain(closes)}.</p> : null}
            </div>
          </ParentCard>

        </div>
        <div className="grid content-start gap-[var(--space-3)]">
          {nextDay ? (
            <ParentCard
              // with two children the card says whose day it is (17 Dec audit: one child's timetable, no name)
              title={`${nextDay === addDays(today, 1) ? "Tomorrow" : weekdayName(nextDay, "long")}${children.length > 1 && shown ? ` for ${shown.first_name}` : ""}`}
              label="Tomorrow"
              cue="lesson"
            >
              <ParentLessons label="Next school day's lessons" lessons={coming.filter((l) => l.on_date === nextDay)} limit={4} looks={looks} />
              <ParentGos>
                <ParentGo cue="lesson" href={`/parent/timetable?${new URLSearchParams({ ...(shown ? { child: shown.child_id } : {}), day: nextDay })}`}>
                  Timetable
                </ParentGo>
              </ParentGos>
            </ParentCard>
          ) : null}

          {notices.length ? (
            <ParentCard title="From the school" cue="board" aside={<Link href={`/parent/notices?${new URLSearchParams(shown ? { child: shown.child_id } : {})}`} className="inline-flex min-h-[var(--tap)] items-center underline">See all</Link>}>
              <ul className="grid gap-[var(--space-3)]">
                {notices.slice(0, 3).map((n) => (
                  <NoticeLine key={n.id} n={n} />
                ))}
              </ul>
            </ParentCard>
          ) : null}

          <ParentCard title="What you sent" cue="ticket" aside={<Link href="/parent/messages" className="inline-flex min-h-[var(--tap)] items-center underline">See all</Link>}>
            {sent.length === 0 ? (
              <p className="text-[var(--ink-muted)]">Nothing yet. The answer comes on WhatsApp.</p>
            ) : (
              <ul className="grid">
                {sent.slice(0, 3).map((r) => (
                  <li key={r.id} className="grid gap-[var(--space-0)] border-t border-[var(--line)] py-[var(--space-2)] first:border-t-0 first:pt-0">
                    <CueRow cue={ticketCue(r.type)} title={about(r)}>
                      <span className="line-clamp-2 whitespace-pre-line text-[var(--ink-muted)]">{r.body}</span>
                      <span className="num text-[length:var(--text-secondary)] text-[var(--ink-muted)]">{day(r.created_at, { day: "numeric", month: "short" }, zone)}</span>
                      {r.answer ? <StatusChip state="answered" words="Answered" compact /> : null}
                    </CueRow>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-x-[var(--space-3)] gap-y-[var(--space-2)] pt-[var(--space-1)]">
              <ActionLink kind="send" href="/parent/send?kind=concern">
                Ask the school
              </ActionLink>
              {SEND.map(([kind, words]) => (
                <ParentGo key={kind} cue={kind} href={`/parent/send?kind=${kind}`}>
                  {words}
                </ParentGo>
              ))}
            </div>
          </ParentCard>
        </div>
      </div>
    </ParentFrame>
  );
}
