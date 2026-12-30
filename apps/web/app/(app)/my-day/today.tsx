import Link from "@/components/link";
import { Card } from "@/components/cards";
import { EntityLink } from "@/components/entity-link";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { CueRow, Face, Fact, ticketCue, type CueName } from "@/components/cue";
import { GradeChip } from "@/components/grade-chip";
import { ActionButton, ActionLink } from "@/components/ui/action";
import { Icon } from "@/lib/icons";
import type { CheckIn } from "@/lib/checkin";
import type { ClassRegister } from "@/lib/day-flow";
import { subjectLook, type Looks } from "@/lib/subject-looks";
import { classWords, gradeOfLabel } from "@/lib/ticket-words";
import { dueWords, type Ticket } from "@/lib/tickets";
import { periodWords, type Support } from "@/lib/today-educator";
import type { MyLesson } from "@/lib/today-data";
import type { OnMeKind, OnMeRow } from "@/lib/work";
import { dateWords } from "@/lib/my-day";
import { CheckInButton } from "./checkin";
import { waitingOnMe } from "./on-me";
import { doneTask } from "./on-me-actions";

// Today (ADR 0263, the "Console by role" map Nimish OK'd 19 Dec 2026): one scroll in the order of the teaching day. Now and next period
// (period numbers, not the clock), then what is due from her today, then her class, then her jobs. Every row: its
// tile and its chips, one button (DESIGN.md §0 rule 13). Colour means one thing school-wide and always carries a word. A part that cannot be read says so; the others still show.

const MAX = 5;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Row = { key: string; cue?: CueName; lead?: React.ReactNode; title: React.ReactNode; facts: React.ReactNode; act?: React.ReactNode; attrs?: Record<string, string> };

/** Today's lists: each row its tile or face, its name, its chips, and the one thing to press. */
function Rows({ rows, label }: { rows: Row[]; label: string }) {
  return (
    <ul className="b-cues" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} {...r.attrs}>
          <CueRow cue={r.cue} lead={r.lead} title={r.title}>
            {r.facts}
          </CueRow>
          {r.act}
        </li>
      ))}
    </ul>
  );
}

export type NowNext = { now: MyLesson | null; next: MyLesson | null; left: number };

/** The lesson running and the next one after it (or the first, before school starts). Lessons are in period order. */
export function nowAndNext(lessons: readonly MyLesson[], at: string | null): NowNext {
  if (at === null) return { now: null, next: null, left: 0 };
  const now = lessons.find((l) => l.starts_at <= at && at < (l.ends_at ?? l.starts_at)) ?? null;
  const ahead = lessons.filter((l) => l.starts_at > at);
  return { now, next: ahead[0] ?? null, left: ahead.length };
}

export function NowCard({
  words,
  nn,
  periods,
  looks,
  subjectOf,
  classOf,
  planHref,
}: {
  words: string | null;
  nn: NowNext;
  periods: Map<string, number>;
  looks: Looks;
  subjectOf: (l: MyLesson) => string;
  classOf: (l: MyLesson) => string;
  planHref: (l: MyLesson) => string;
}) {
  const p = (l: MyLesson) => periodWords(periods.get(l.period_id), l.starts_at);
  const topic = (l: MyLesson) => l.activity?.name ?? l.name;
  return (
    <Section id="today-now" label="Now and next" title="Now and next">
      <div className="b-today-now" data-today-now="">
        {nn.now ? (
          <Card className="b-now-card" data-now-lesson={nn.now.session_id} data-subject={subjectLook(looks, nn.now.subject)}>
            <span className="b-now-i" aria-hidden="true">
              <Icon name={subjectLook(looks, nn.now.subject)} size={32} />
            </span>
            <span className="b-now-b">
              <span className="b-now-k">{`Now · ${p(nn.now)}`}</span>
              <b className="b-now-t">{topic(nn.now)}</b>
              <span className="b-now-l">{`${subjectOf(nn.now)} · ${classOf(nn.now)}`}</span>
            </span>
            <span className="b-tl-acts">
              <ActionLink kind="check" primary icon="materials" href={planHref(nn.now)} scroll={false} data-now-plan="">
                Plan
              </ActionLink>
              <ActionLink kind="check" icon="correct" href={`/period/${nn.now.session_id}`} data-now-record="">
                Record
              </ActionLink>
            </span>
          </Card>
        ) : (
          <p className="b-muted" data-now-none="">
            {words ?? (nn.next ? "No lesson of yours is running now." : "No more lessons of yours today.")}
          </p>
        )}
        {nn.next ? (
          <Rows
            label="Next lesson"
            rows={[
              {
                key: nn.next.session_id,
                attrs: { "data-next-lesson": nn.next.session_id },
                lead: (
                  <span className="b-subjtile" data-subject={subjectLook(looks, nn.next.subject)} aria-hidden="true">
                    <Icon name={subjectLook(looks, nn.next.subject)} size={20} />
                  </span>
                ),
                title: topic(nn.next),
                facts: (
                  <>
                    <Fact icon="next">{`Next, ${p(nn.next)}`}</Fact>
                    <Fact icon="class">{`${subjectOf(nn.next)}, ${classOf(nn.next)}`}</Fact>
                  </>
                ),
                act: (
                  <ActionLink kind="check" small icon="materials" href={planHref(nn.next)} scroll={false}>
                    Plan
                  </ActionLink>
                ),
              },
            ]}
          />
        ) : null}
      </div>
    </Section>
  );
}

// who answers, as /children/parents says it, only where it is not the reader: the level's owning role, else for a leader the class's educators
const replier = (t: Ticket, roles: Map<string, string>, leader: boolean) => {
  const by = t.owner_role ? (roles.get(t.owner_role) ?? t.owner_role) : t.class_label ? (leader ? "Class educators" : null) : "Coordinator";
  return by ? <Fact icon="educator">{by}</Fact> : null;
};
const dayOf = (at: Date, zone: string) => new Date(at).toLocaleDateString("en-CA", { timeZone: zone });

export function DueToday({
  leader,
  today,
  zone,
  check,
  checkIn,
  registers,
  tickets,
  claims,
  names,
  roles,
  now,
}: {
  leader: boolean;
  today: string;
  zone: string;
  check: CheckIn | null;
  checkIn: React.ReactNode;
  registers: ClassRegister[] | null;
  tickets: Ticket[] | null;
  /** Staff claims that wait for this person's yes, and the ones to pay (ADR 0322). */ claims: { approve: number; pay: number } | null;
  names: Map<number, string>;
  roles: Map<string, string>;
  now: number;
}) {
  const regs = (registers ?? []).filter((r) => r.open > 0);
  const asks = (tickets ?? []).slice(0, MAX);
  const rows: Row[] = [
    ...regs.map((r) => ({
      key: `reg-${r.id}`,
      attrs: { "data-due": "register" },
      cue: "register" as const,
      title: r.open === r.total ? "Take attendance" : "Finish attendance",
      facts: (
        <>
          <StatusChip state="waiting" words="Today" compact />
          <Fact icon="class">{r.name}</Fact>
          {r.open === r.total ? null : <Fact icon="register">{`${r.total - r.open} of ${r.total}`}</Fact>}
        </>
      ),
      act: (
        <ActionLink kind="take" primary small href={`/attendance?class=${r.id}`} data-take-register={r.id}>
          Take
        </ActionLink>
      ),
    })),
    ...asks.map((t) => {
      const due = dueWords(t, now);
      const who = t.conversation != null ? names.get(t.conversation) : undefined;
      return {
        key: `t-${t.id}`,
        attrs: { "data-due": "parent", "data-day-ticket": t.id },
        cue: ticketCue(t.type_code),
        title: t.type_label ?? "A parent's question",
        // amber only when the answer is due today; one due later is quiet (colour means one thing school-wide)
        facts: (
          <>
            <StatusChip state={due.late ? "overdue" : t.reply_due && dayOf(t.reply_due, zone) === today ? "waiting" : "blank"} words={due.late ? `${due.words.replace("late ", "")} late` : due.words} compact />
            {t.class_label ? <GradeChip grade={gradeOfLabel(t.class_label)} label={classWords(t.class_label)} /> : null}
            {who ? (
              <Fact icon="parent">
                <EntityLink kind="ticket" id={t.id} inside>
                  {who}
                </EntityLink>
              </Fact>
            ) : null}
            {replier(t, roles, leader)}
          </>
        ),
        act: (
          <ActionLink kind="send" small icon="tickets" href={`/children/parents?t=${t.id}`}>
            Reply
          </ActionLink>
        ),
      };
    }),
  ];
  const claim = (n: number, to: string, act: string, href: string): Row[] =>
    n ? [{ key: `claims-${to}`, attrs: { "data-due": "claims" }, cue: "claims", title: `${plural(n, "staff claim")} to ${to}`, facts: null, act: <ActionLink kind={to === "pay" ? "pay" : "sign"} small href={href}>{act}</ActionLink> }] : [];
  rows.push(...claim(claims?.approve ?? 0, "approve", "Look and approve", "/money/approve"), ...claim(claims?.pay ?? 0, "pay", "Pay", "/money/pay"));
  const more = (tickets?.length ?? 0) - asks.length;
  const nothing = !rows.length && !(check && !check.at) && registers !== null && tickets !== null;
  return (
    <Section
      id="today-due"
      label="Due now"
      title="Due now"
      count={rows.length || undefined}
      aside={more > 0 ? <Link href="/children/parents">{`${more} more parent ${more === 1 ? "question" : "questions"}`}</Link> : null}
    >
      <Card className="b-daystep" data-today-due="">
        {check ? <div data-step-part="checkin">{checkIn}</div> : null}
        {rows.length ? <Rows rows={rows} label="Due now" /> : null}
        {registers === null ? <p className="b-muted">The register could not be read just now.</p> : null}
        {tickets === null ? <p className="b-muted">Parent questions could not be read just now.</p> : null}
        {nothing ? (
          <p className="b-flow-done" data-due-none="">
            <Icon name="done" size={18} />
            Nothing is due from you today.
          </p>
        ) : null}
      </Card>
    </Section>
  );
}

export function CheckInDone({ check, zone }: { check: CheckIn; zone: string }) {
  if (!check.at) return null;
  const at = new Date(check.at).toLocaleTimeString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false });
  return (
    <p className="b-flow-done b-today-in" data-checked-in="">
      <Icon name="done" size={18} />
      {`Checked in at ${at}${check.how === "wifi" ? " on the school Wi-Fi" : ""}`}
    </p>
  );
}

export function CheckInRow({ check, zone, mayNameWifi, firstName }: { check: CheckIn; zone: string; mayNameWifi: boolean; firstName: string }) {
  return check.at ? <CheckInDone check={check} zone={zone} /> : <CheckInButton atSchool={check.atSchool} mayNameWifi={mayNameWifi} firstName={firstName} />;
}

// `open`: the school is open today (`school_open_on`, ADR 0330); on a closed day no register is waited for
export function MyClass({ registers, support, open }: { registers: ClassRegister[] | null; support: Map<string, Support> | null; open: boolean }) {
  if (registers !== null && !registers.length) return null; // no class of her own: nothing to show here
  const rows: Row[] = [];
  for (const r of registers ?? []) {
    const away = r.kids.filter((k) => k.mark === "away");
    const taken = r.open !== r.total;
    rows.push({
      key: `away-${r.id}`,
      attrs: { "data-class-away": r.id },
      cue: "classChat",
      title: r.name,
      facts: !taken ? (
        <StatusChip state={open ? "waiting" : "holiday"} words={open ? "Attendance not taken" : "School is closed today"} compact />
      ) : (
        <>
          <StatusChip state="done" words={`${r.here + r.late} of ${r.total} in`} compact />
          {away.map((k) => (
            <Fact key={k.id} icon="absent">{k.name.split(" ")[0]}</Fact>
          ))}
        </>
      ),
      act: (
        <ActionLink kind="take" small href={`/attendance?class=${r.id}`}>
          See
        </ActionLink>
      ),
    });
    const kids = r.kids.filter((k) => support?.has(k.id));
    for (const k of kids) {
      const s = support!.get(k.id)!;
      rows.push({
        key: `sup-${k.id}`,
        attrs: { "data-support": k.id },
        lead: <Face name={k.name} />,
        title: (
          <EntityLink kind="child" id={k.id}>
            {k.name}
          </EntityLink>
        ),
        facts: (
          <>
            {s.red ? <StatusChip state="waiting" words={`${plural(s.red, "note")} needing an adult`} compact /> : null}
            {s.amber ? <Fact icon="note">{`${plural(s.amber, "note")} to support`}</Fact> : null}
          </>
        ),
      });
    }
  }
  return (
    <Section id="today-class" label="My class" title="My class">
      <Card className="b-daystep" data-today-class="">
        {registers === null ? <p className="b-muted">Your class could not be read just now.</p> : <Rows rows={rows} label="My class" />}
        {support === null ? <p className="b-muted">Notes to support could not be read just now.</p> : null}
      </Card>
    </Section>
  );
}

// The jobs on the person from the school's records (public.on_me, ADR 0267): her tasks, scans to upload, notes to sign and parent messages.
// Lessons, cover and duties are already on this page in their own cards. The card shows the first MAX, late first; the rest are on My jobs.
const JOB_KINDS = new Set<OnMeKind>(["task", "upload", "notes", "ticket"]);

export function MyJobs({ mine, today }: { mine: readonly OnMeRow[] | null; today: string }) {
  const open = (mine ?? [])
    .filter((r) => r.kind === "task")
    .sort((a, b) => Number(b.bucket === "late") - Number(a.bucket === "late") || Number(b.urgent) - Number(a.urgent) || (a.on_date ?? "9").localeCompare(b.on_date ?? "9"));
  const more = (mine ?? []).filter((r) => JOB_KINDS.has(r.kind)).length;
  const shown = open.slice(0, MAX);
  return (
    <Section
      id="today-jobs"
      label="My jobs"
      title="My jobs"
      // the tab's own count, late or on today: one number for My jobs wherever it is said
      count={mine ? waitingOnMe(mine) || undefined : undefined}
      aside={more > shown.length ? <Link href="/my-day?show=onme">All my jobs</Link> : null}
    >
      {/* no task here: one line, not a box as tall as the list beside it (page check 10, 179) */}
      <Card className="b-daystep self-start" data-today-jobs="">
        {mine === null ? <p className="b-muted">Your jobs could not be read just now.</p> : null}
        {mine && !more ? (
          <p className="b-flow-done">
            <Icon name="done" size={18} />
            No job is waiting on you.
          </p>
        ) : null}
        {/* parent questions, papers and notes are counted here and listed on My jobs: never a count above an empty box */}
        {mine && more && !shown.length ? <p className="b-muted">{`No task for you. ${plural(more, "other job")} ${more === 1 ? "is" : "are"} under All my jobs.`}</p> : null}
        {shown.length ? (
          <Rows
            label="My jobs"
            rows={shown.map((t) => ({
              key: t.ref,
              attrs: { "data-job": t.ref },
              cue: t.extra?.event_id ? "eventTask" : "task",
              title: <Link href={`/work/tasks/${t.ref}`}>{t.title}</Link>,
              facts: (
                <>
                  {t.bucket === "late" ? (
                    <StatusChip state="overdue" words="Late" compact />
                  ) : t.on_date === today ? (
                    <StatusChip state="waiting" words="Today" compact />
                  ) : (
                    <Fact icon="week">{t.on_date ? dateWords(t.on_date) : "No date"}</Fact>
                  )}
                  {t.urgent ? <StatusChip state="doNow" words="Urgent" compact /> : null}
                  {typeof t.extra?.event === "string" ? <Fact icon="event">{t.extra.event}</Fact> : null}
                </>
              ),
              act: Number(t.extra?.must_send) ? (
                <ActionLink kind="send" small href={`/work/tasks/${t.ref}`}>
                  Send
                </ActionLink>
              ) : (
                <form action={doneTask}>
                  <input type="hidden" name="task" value={t.ref} />
                  <ActionButton kind="sign" icon="confirm" small data-done={t.ref}>
                    Done
                  </ActionButton>
                </form>
              ),
            }))}
          />
        ) : null}
      </Card>
    </Section>
  );
}
