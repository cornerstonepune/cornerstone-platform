import Link from "@/components/link";
import { Card } from "@/components/cards";
import { EntityLink } from "@/components/entity-link";
import { Section } from "@/components/section";
import { StatTiles, type Stat } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { SubjectDot } from "@/components/subject-tag";
import { ActionLink } from "@/components/ui/action";
import { Icon } from "@/lib/icons";
import type { CheckIn } from "@/lib/checkin";
import type { ClassRegister } from "@/lib/day-flow";
import { subjectLook, type Looks } from "@/lib/subject-looks";
import { dueWords, type Ticket } from "@/lib/tickets";
import { periodWords, type Support } from "@/lib/today-educator";
import type { MyLesson } from "@/lib/today-data";
import type { OnMeKind, OnMeRow } from "@/lib/work";
import { dateWords } from "@/lib/my-day";
import { CheckInButton } from "./checkin";

// Today (ADR 0263, the "Console by role" map Nimish OK'd 19 Dec 2026): one scroll in the order of the teaching day. Now and next period
// (period numbers, not the clock), then what is due from her today, then her class, then her jobs. Every row: a short title, one detail
// line, one button. Colour means one thing school-wide (red late, amber needs you today, green done, clay the main action) and always
// carries a word. A part that cannot be read says so; the others still show.

const MAX = 5;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Row = { key: string; title: React.ReactNode; line: React.ReactNode; act?: React.ReactNode; chip?: React.ReactNode; attrs?: Record<string, string> };

function Rows({ rows, label }: { rows: Row[]; label: string }) {
  return (
    <ul className="b-rows b-today-rows" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} {...r.attrs}>
          {r.chip ?? <span />}
          <span className="b-row-main">
            <b>{r.title}</b>
            <span>{r.line}</span>
          </span>
          {r.act ?? <span />}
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
            <span className="b-now-k">{`Now · ${p(nn.now)}`}</span>
            <b className="b-now-t">
              <SubjectDot look={subjectLook(looks, nn.now.subject)} words={subjectOf(nn.now)} />
              {` · ${classOf(nn.now)}`}
            </b>
            <span className="b-now-l">{topic(nn.now)}</span>
            <span className="b-tl-acts">
              <ActionLink kind="check" primary href={planHref(nn.now)} scroll={false} data-now-plan="">
                Plan
              </ActionLink>
              <ActionLink kind="check" small href={`/period/${nn.now.session_id}`} data-now-record="">
                Record after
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
                title: `Next: ${p(nn.next)} ${subjectOf(nn.next)}`,
                line: `${classOf(nn.next)} · ${topic(nn.next)}`,
                act: (
                  <ActionLink kind="check" small href={planHref(nn.next)} scroll={false}>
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

// who answers, as /children/parents says it: the level's owning role, else the class's educators (her, on her own Today), else the coordinator
const replier = (t: Ticket, roles: Map<string, string>, leader: boolean) =>
  t.owner_role
    ? `${roles.get(t.owner_role) ?? t.owner_role} replies`
    : t.class_label
      ? leader
        ? "class educators reply"
        : "you reply"
      : "coordinator replies";
const dayOf = (at: Date, zone: string) => new Date(at).toLocaleDateString("en-CA", { timeZone: zone });

export function DueToday({
  leader,
  today,
  zone,
  check,
  checkIn,
  registers,
  tickets,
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
      chip: <StatusChip state="waiting" words="Today" round />,
      title: r.open === r.total ? "Take attendance" : "Finish attendance",
      line: `${r.name} · ${r.open === r.total ? "not taken" : `${r.total - r.open} of ${r.total} marked`}`,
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
        // amber "Today" only when the answer is due today; one due later is quiet (colour means one thing school-wide)
        chip: due.late ? (
          <StatusChip state="late" words="Late" round />
        ) : t.reply_due && dayOf(t.reply_due, zone) === today ? (
          <StatusChip state="waiting" words="Today" round />
        ) : (
          <StatusChip state="blank" words="Later" round />
        ),
        title: who ? `Reply to ${who}` : `Reply: ${t.type_label ?? "a parent's question"}`,
        line: `Parent question · ${replier(t, roles, leader)} · ${due.words}`,
        act: (
          <ActionLink kind="send" small href={`/children/parents?t=${t.id}`}>
            Reply
          </ActionLink>
        ),
      };
    }),
  ];
  const more = (tickets?.length ?? 0) - asks.length;
  const nothing = !rows.length && !(check && !check.at) && registers !== null && tickets !== null;
  return (
    <Section
      id="today-due"
      label="Due today"
      title="Due today"
      count={rows.length || undefined}
      aside={more > 0 ? <Link href="/children/parents">{`${more} more parent ${more === 1 ? "question" : "questions"}`}</Link> : null}
    >
      <Card className="b-daystep" data-today-due="">
        {check ? <div data-step-part="checkin">{checkIn}</div> : null}
        {rows.length ? <Rows rows={rows} label="Due today" /> : null}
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

export function MyClass({ registers, support }: { registers: ClassRegister[] | null; support: Map<string, Support> | null }) {
  if (registers !== null && !registers.length) return null; // no class of her own: nothing to show here
  const rows: Row[] = [];
  for (const r of registers ?? []) {
    const away = r.kids.filter((k) => k.mark === "away");
    rows.push({
      key: `away-${r.id}`,
      attrs: { "data-class-away": r.id },
      chip:
        r.open === r.total ? (
          <StatusChip state="waiting" words="Not taken" round />
        ) : away.length ? (
          <StatusChip state="absent" words="Away" round />
        ) : (
          <StatusChip state="done" words="All in" round />
        ),
      title: r.name,
      line:
        r.open === r.total
          ? "Attendance not taken yet"
          : away.length
            ? `${plural(away.length, "child", "children")} away: ${away.map((k) => k.name.split(" ")[0]).join(", ")}`
            : `All ${r.here + r.late} of ${r.total} children in`,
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
        chip: s.red ? <StatusChip state="late" words="Needs an adult" round /> : <StatusChip state="waiting" words="To support" round />,
        title: (
          <EntityLink kind="child" id={k.id}>
            {k.name}
          </EntityLink>
        ),
        line: [s.red ? `${plural(s.red, "note")} needing an adult` : null, s.amber ? `${plural(s.amber, "note")} to support, last 6 weeks` : null]
          .filter(Boolean)
          .join(" · "),
      });
    }
  }
  return (
    <Section id="today-class" label="My class" title="My class" why="Who is away today, and children with notes to support.">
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
      count={more || undefined}
      aside={more > shown.length ? <Link href="/my-day?show=onme">All my jobs</Link> : null}
    >
      <Card className="b-daystep" data-today-jobs="">
        {mine === null ? <p className="b-muted">Your jobs could not be read just now.</p> : null}
        {mine && !more ? (
          <p className="b-flow-done">
            <Icon name="done" size={18} />
            No job is waiting on you.
          </p>
        ) : null}
        {shown.length ? (
          <Rows
            label="My jobs"
            rows={shown.map((t) => ({
              key: t.ref,
              attrs: { "data-job": t.ref },
              chip: t.bucket === "late" ? (
                <StatusChip state="late" words="Late" round />
              ) : t.on_date === today || t.urgent ? (
                <StatusChip state="waiting" words="Today" round />
              ) : (
                <StatusChip state="blank" words="Later" round />
              ),
              title: t.title,
              line: [t.on_date ? (t.on_date === today ? "due today" : `due ${dateWords(t.on_date)}`) : "no date", typeof t.extra?.event === "string" ? t.extra.event : null]
                .filter(Boolean)
                .join(" · "),
              act: (
                <ActionLink kind="check" small href={`/work/tasks/${t.ref}`}>
                  Open
                </ActionLink>
              ),
            }))}
          />
        ) : null}
      </Card>
    </Section>
  );
}

/** A leader's four school figures, each a count with its noun (Coordinator and founder Today, ADR 0263). */
export function SchoolFigures({
  inToday,
  lateAsks,
  lateNotes,
  notDone,
}: {
  inToday: { here: number; of: number } | null;
  lateAsks: number | null;
  lateNotes: number | null;
  notDone: number | null;
}) {
  const stats: Stat[] = [
    inToday
      ? { id: "school-in", line: "children in today", n: inToday.here, value: `of ${inToday.of}`, href: "/attendance" }
      : { id: "school-in", line: "children in today (no attendance file yet)" },
    lateAsks === null
      ? { id: "school-late", line: "parent questions late" }
      : {
          id: "school-late",
          n: lateAsks,
          line: lateAsks === 1 ? "parent question late" : "parent questions late",
          tone: lateAsks ? "act" : "ok",
          href: "/children/parents",
        },
    lateNotes === null
      ? { id: "school-notes", line: "notes left unconfirmed" }
      : {
          id: "school-notes",
          n: lateNotes,
          line: lateNotes === 1 ? "note left unconfirmed" : "notes left unconfirmed",
          tone: lateNotes ? "wait" : "ok",
          href: "/notes",
        },
    notDone === null
      ? { id: "school-undone", line: "lessons not done last week" }
      : { id: "school-undone", n: notDone, line: notDone === 1 ? "lesson not done last week" : "lessons not done last week", tone: notDone ? "wait" : "ok" },
  ];
  return (
    <div data-school-figures="">
      <StatTiles label="The school today" stats={stats} />
    </div>
  );
}
