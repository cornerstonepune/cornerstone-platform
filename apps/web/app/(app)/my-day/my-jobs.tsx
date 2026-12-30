import Link from "@/components/link";
import { Card } from "@/components/cards";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { Fact, type CueName } from "@/components/cue";
import { ActionButton, ActionLink } from "@/components/ui/action";
import { Icon } from "@/lib/icons";
import type { OnMeKind, OnMeRow } from "@/lib/work";
import { KindTile } from "@/components/kind-tile";
import { dateWords, type Waiting } from "@/lib/my-day";
import { waitingOnMe, type Type } from "./on-me";
import { doneTask } from "./on-me-actions";
import { MAX, plural, Rows, type Row } from "./today";

// The jobs on the person from the school's records (public.on_me, ADR 0267): her tasks, scans to upload, notes to sign and parent messages.
// Lessons, cover and duties are already on this page in their own cards. The card shows the first MAX, late first; the rest are on My jobs.
const JOB_KINDS = new Set<OnMeKind>(["task", "upload", "notes", "ticket"]);

const LANE_ORDER: Waiting["lane"][] = ["now", "week", "ready"];

/** The jobs that are no task: what each is called, how many a row holds, and where My jobs narrows to it (`?type=`). */
const OTHER_JOBS: { kind: OnMeKind; type: Type; cue: CueName; one: string; many: string; n: (r: OnMeRow) => number }[] = [
  { kind: "ticket", type: "parents", cue: "ticket", one: "parent question", many: "parent questions", n: () => 1 },
  { kind: "upload", type: "papers", cue: "upload", one: "assessment to upload", many: "assessments to upload", n: () => 1 },
  { kind: "notes", type: "papers", cue: "notes", one: "parent note to sign", many: "parent notes to sign", n: (r) => r.n ?? 1 },
];

export function MyJobs({ mine, today }: { mine: readonly OnMeRow[] | null; today: string }) {
  const open = (mine ?? [])
    .filter((r) => r.kind === "task")
    .sort((a, b) => Number(b.bucket === "late") - Number(a.bucket === "late") || Number(b.urgent) - Number(a.urgent) || (a.on_date ?? "9").localeCompare(b.on_date ?? "9"));
  const shown = open.slice(0, MAX);
  // the jobs that are no task are counted by kind, each line opening its list: never a count above an empty box (page check 10)
  const others = (mine ?? []).filter((r) => r.kind !== "task" && JOB_KINDS.has(r.kind));
  const kinds = OTHER_JOBS.map((k) => ({ ...k, rows: others.filter((r) => r.kind === k.kind) })).filter((k) => k.rows.length);
  const rows: Row[] = [
    ...shown.map((t): Row => ({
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
    })),
    ...kinds.map((k): Row => {
      const n = k.rows.reduce((sum, r) => sum + k.n(r), 0);
      const late = k.rows.filter((r) => r.bucket === "late").length;
      const href = `/my-day?show=onme&type=${k.type}`;
      return {
        key: k.kind,
        attrs: { "data-jobs-kind": k.kind },
        cue: k.cue,
        title: <Link href={href}>{plural(n, k.one, k.many)}</Link>,
        facts: late ? <StatusChip state="overdue" words={`${late} late`} compact /> : null,
        act: <ActionLink kind="check" small href={href} aria-label={`See my ${k.many}`}>See</ActionLink>,
      };
    }),
  ];
  return (
    <Section
      id="today-jobs"
      label="My jobs"
      title="My jobs"
      // the tab's own count, late or on today: one number for My jobs wherever it is said
      count={mine ? waitingOnMe(mine) || undefined : undefined}
      aside={open.length + others.length ? <Link href="/my-day?show=onme">All my jobs</Link> : null}
    >
      <Card className="b-daystep self-start" data-today-jobs="">
        {mine === null ? <p className="b-muted">Your jobs could not be read just now.</p> : null}
        {mine && !rows.length ? (
          <p className="b-flow-done">
            <Icon name="done" size={18} />
            No job is waiting on you.
          </p>
        ) : null}
        {rows.length ? <Rows label="My jobs" rows={rows} /> : null}
      </Card>
    </Section>
  );
}

/** The school's work that waits on the person, one line a kind and class, the soonest first: the same cards as the Waiting on you tab. */
export function WaitingOnYou({ cards, count }: { cards: readonly Waiting[]; count: number }) {
  if (!cards.length) return null;
  const first = [...cards].sort((a, b) => LANE_ORDER.indexOf(a.lane) - LANE_ORDER.indexOf(b.lane)).slice(0, MAX);
  return (
    <Section id="today-waiting" label="Waiting on you" title="Waiting on you" count={count || undefined} aside={<Link href="/my-day?show=work">All that waits</Link>}>
      <Card className="b-daystep" data-today-waiting="">
        <Rows
          label="Waiting on you"
          rows={first.map(({ card }): Row => ({
            key: card.key,
            attrs: { "data-waits": card.key },
            lead: <KindTile kind={card.kind} />,
            title: card.title,
            facts: (
              <>
                {card.progress ? <StatusChip state="waiting" words={card.progress} compact /> : null}
                <Fact icon="class">{card.sub}</Fact>
              </>
            ),
            act: card.action ? <ActionLink kind={card.action.kind ?? "check"} small href={card.action.href}>{card.action.label}</ActionLink> : null,
          }))}
        />
      </Card>
    </Section>
  );
}
