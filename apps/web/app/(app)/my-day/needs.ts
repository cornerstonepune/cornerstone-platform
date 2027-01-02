import type { CueName } from "@/components/cue";
import { ticketCue } from "@/components/cue";
import type { Kind as Tile } from "@/components/kind-tile";
import type { State } from "@/components/status-chip";
import type { ActionKind } from "@/components/ui/action";
import type { ClassRegister } from "@/lib/day-flow";
import { addDays, DONE_WORDS, dateWords, doneHome, JOB, TILE } from "@/lib/my-day";
import type { Finished } from "@/lib/my-day-done";
import { saidClass } from "@/lib/ticket-words";
import { dueWords, type Ticket } from "@/lib/tickets";
import type { Wait as SchoolWait } from "@/lib/today-school";
import { SCHOOL_URGENCY, type WaitRow } from "@/lib/today-waiting";
import { count, KINDS, TODO_GROUPS, type Kind, type Task } from "@/lib/todo";
import type { EventLine, OnMeRow, TaskLine } from "@/lib/work";
import { WAIT_TAGS, type Wait } from "../setup/families/waits";

// What needs a person, as one list (ADR 0339). Every source My day used to draw in a part of its own (parents' questions, attendance, jobs, families' money and
// bookings, classes' papers, the school's counts, staff claims) gives rows of one shape: what it is, whom it is about, when, and the one next step. Each thing is
// here once. Nothing is read here: the page reads, this only words and orders.

/** `at`: the day or moment it is measured by, the order within a group. */
export type When = { rank: 0 | 1 | 2 | 3 | 4; words: string; at?: string | null };
/** `chat`: it opens a parent's WhatsApp with the words written. `done`: a job ticked off in its row. */
export type Step = { say: string; kind: ActionKind; href: string; chat?: boolean } | { done: string };
export type About = { words: string; href?: string };
export type Need = {
  key: string;
  tag: "families" | "classes" | "staff" | "jobs";
  cue?: CueName;
  tile?: Tile;
  title: string;
  /** The thing itself, or (with `row`) what is behind the line, opened on the right. */
  href: string | null;
  row?: WaitRow;
  /** The classes it is about, as the record names them. */
  classes: readonly string[];
  about?: readonly About[];
  when: When;
  urgent?: boolean;
  step: Step | null;
  attrs?: Record<string, string>;
};

const TODAY: When = { rank: 1, words: "Today" };
const WEEK: When = { rank: 2, words: "This week" };
const READY: When = { rank: 4, words: "When ready" };
/** A row's chip: late is red, today amber; anything later is quiet words. */
export const chipOf = (w: When): State | null => (w.rank === 0 ? "overdue" : w.rank === 1 ? "waiting" : null);

const clock = (t: string | null) => (t ? `${Number(t.slice(0, 2))}:${t.slice(3, 5)}` : null);
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
/** A day as it is said beside today: "3 days late", "Today", "Tomorrow, 9:30", "Mon 12-Jan". */
export function whenOn(on: string | null, today: string, time: string | null = null): When {
  if (!on) return { rank: 4, words: "No date" };
  const at = `${on}${time ? `T${time}` : ""}`;
  const n = days(on, today);
  if (n > 0) return { rank: 0, words: `${n} ${n === 1 ? "day" : "days"} late`, at };
  if (n === 0) return { rank: 1, words: clock(time) ?? "Today", at };
  return { rank: on <= addDays(today, 7) ? 2 : 3, words: [n === -1 ? "Tomorrow" : dateWords(on), clock(time)].filter(Boolean).join(", "), at };
}

/** Late first, then today, this week, a later day, and what has no day; in each, urgent first, then the oldest. */
export const inOrder = (needs: readonly Need[]): Need[] =>
  needs
    .map((n, i) => ({ n, i }))
    .sort((a, b) => a.n.when.rank - b.n.when.rank || Number(!!b.n.urgent) - Number(!!a.n.urgent) || (a.n.when.at ?? "~").localeCompare(b.n.when.at ?? "~") || a.i - b.i)
    .map(({ n }) => n);

/** Today's attendance still to take, a line a class. */
export const registerNeeds = (registers: readonly ClassRegister[] | null, today: string): Need[] =>
  (registers ?? []).filter((r) => r.open > 0).map((r) => ({
    key: `register-${r.id}`, tag: "classes", cue: "register", title: r.open === r.total ? "Take attendance" : "Finish attendance", href: `/attendance?class=${r.id}`, classes: [r.label],
    about: r.open === r.total ? [] : [{ words: `${r.total - r.open} of ${r.total} marked` }], when: { ...TODAY, at: today },
    step: { say: "Take", kind: "take", href: `/attendance?class=${r.id}` }, attrs: { "data-take-register": r.id },
  }));

const BARE = new Set([null, "other"]);
/** What parents wrote that nobody has answered, a line each, with who wrote where it may be said. */
export const ticketNeeds = (tickets: readonly Ticket[] | null, names: ReadonlyMap<string, string>, now: number, today: string, zone: string): Need[] =>
  (tickets ?? []).map((t) => {
    const due = dueWords(t, now);
    const who = names.get(t.id);
    const label = (t.type_label ?? "").replace(/ \(.*\)$/, "");
    const at = t.reply_due ? new Date(t.reply_due).toISOString() : null;
    const on = t.reply_due ? new Date(t.reply_due).toLocaleDateString("en-CA", { timeZone: zone }) : null;
    const href = `/children/parents?t=${t.id}`;
    return {
      key: `ticket-${t.id}`, tag: "families", cue: ticketCue(t.type_code), title: BARE.has(t.type_code) || !label ? "Message from a parent" : `Message: ${label[0].toLowerCase()}${label.slice(1)}`, href,
      classes: t.class_label ? [t.class_label] : [], about: who ? [{ words: who }] : [],
      // due today: how long is left; a later day: the day
      when: due.late ? { rank: 0, words: `${due.words.replace("late ", "")} late`, at } : on && on > today ? { ...whenOn(on, today), at } : { rank: 1, words: due.words, at },
      step: { say: "Reply", kind: "send", href }, attrs: { "data-day-ticket": t.id },
    };
  });

const SETS: Record<string, string> = { focus: "home assessments", custom: "chosen papers" };
const str = (v: unknown) => (typeof v === "string" ? v : null);
/** What the school's records put on the person (public.on_me, ADR 0267): jobs, papers to upload, notes to sign, cover and duties. Her lessons stand above the list and
 *  parents' questions have their own lines. */
export const jobNeeds = (rows: readonly OnMeRow[] | null, today: string): Need[] =>
  (rows ?? []).flatMap((r): Need[] => {
    const x = r.extra ?? {};
    const span = r.at_time ? [clock(r.at_time), clock(str(x.ends_at))].filter(Boolean).join("–") : null;
    const when = whenOn(r.on_date, today, r.at_time);
    const base = { key: `${r.kind}-${r.ref}-${r.on_date ?? ""}`, classes: [], when: r.bucket === "late" && when.rank ? { rank: 0 as const, words: "Late", at: when.at } : when, urgent: r.urgent };
    const ofClass = r.detail && /^(PG|N|K\d|G\d+|Grade \d+|Nursery)\b/.test(r.detail) ? [r.detail.split(" · ")[0]] : [];
    const detail = r.detail && !ofClass.length ? [{ words: r.detail }] : [];
    if (r.kind === "task") {
      const event = str(x.event);
      const state = x.state === "doing" ? "Doing" : x.state === "waiting" ? "Waiting" : null;
      return [{
        ...base, tag: "jobs", cue: x.event_id ? "eventTask" : "task", title: r.title ?? "Job", href: `/work/tasks/${r.ref}`,
        about: [...(event ? [{ words: event, href: `/work/events/${String(x.event_id)}` }] : []), ...(state ? [{ words: state }] : [])],
        step: Number(x.must_send) ? { say: "Send", kind: "send", href: `/work/tasks/${r.ref}` } : { done: r.ref }, attrs: { "data-job": r.ref },
      }];
    }
    if (r.kind === "upload") {
      const href = `/children/assessments/${r.ref}`;
      return [{ ...base, tag: "classes", cue: "upload", title: `Upload ${r.title ?? SETS[str(x.kind) ?? ""] ?? "papers"}`, href, classes: ofClass, about: [...detail, ...(r.n ? [{ words: count(r.n, "copy", "copies") }] : [])], step: { say: "Upload", kind: "upload", href } }];
    }
    if (r.kind === "notes") {
      const href = `/children/assessments/parent-notes?${new URLSearchParams({ assessment: r.ref, state: "sign" })}`;
      return [{ ...base, tag: "classes", cue: "notes", title: `Sign ${count(r.n ?? 1, "parent note")}`, href, classes: ofClass, about: detail, step: { say: "Sign", kind: "sign", href } }];
    }
    if (r.kind === "cover") {
      const href = `/my-day?${new URLSearchParams({ day: r.on_date ?? "", ...(r.n ? { open: `lesson:${r.ref}` } : {}) })}`;
      return [{ ...base, tag: "jobs", cue: "cover", title: `Cover ${r.title ?? "a class"}`, href, about: [{ words: r.n ? count(r.n, "lesson") : "The whole day" }], step: { say: "See lessons", kind: "check", href } }];
    }
    if (r.kind === "duty") return [{ ...base, tag: "jobs", cue: "duty", title: r.title ?? "Duty", href: "/work/duties", about: [r.detail, span].flatMap((w) => (w ? [{ words: w }] : [])), step: null, attrs: { "data-duty": r.ref } }];
    return [];
  });

/** The events the person is planning. */
export const eventNeeds = (events: readonly EventLine[], me: string, today: string): Need[] =>
  events.filter((e) => e.owner_id === me && e.state === "planning").map((e) => ({
    key: `event-${e.id}`, tag: "jobs", cue: "event", title: e.name, href: `/work/events/${e.id}`, classes: [], about: [{ words: `${e.done} of ${count(e.tasks, "job")} done${e.late ? `, ${e.late} late` : ""}` }],
    when: whenOn(e.on_date, today), step: { say: "Open", kind: "check", href: `/work/events/${e.id}` }, attrs: { "data-my-event": e.id },
  }));

/** Up to this many families are named, a line each with its own next step; more are one line that opens their list. */
const NAMED = 3;
const MANY: Partial<Record<keyof typeof WAIT_TAGS, { title: string; cue: CueName }>> = {
  claims: { title: "Payments to check", cue: "fees" },
  late: { title: "Fees late", cue: "fees" },
  receipts: { title: "Receipts to send", cue: "receipt" },
  book: { title: "not booked", cue: "daycare" },
  joining: { title: "Onboarding forms not back", cue: "document" },
};
/** What waits with families, as the list of families counts it (its tags): the same families under the same words, so the two can never disagree. Their questions have
 *  their own lines. `month`: the month parents book now. */
export const familyNeeds = (lines: readonly { id: string; name: string | null; waits: readonly Wait[] }[], today: string, month: string): Need[] =>
  Object.entries(MANY).flatMap(([tag, many]): Need[] => {
    const { kinds } = WAIT_TAGS[tag as keyof typeof WAIT_TAGS];
    const rows = lines.flatMap((f) => f.waits.filter((w) => kinds.includes(w.kind)).slice(0, 1).map((w) => ({ f, w })));
    const when = (w: Wait): When => (w.since ? whenOn(w.since, today) : w.by ? { ...whenOn(w.by, today), ...(w.by > today ? { words: `By ${dateWords(w.by)}` } : {}) } : tag === "joining" ? WEEK : { ...TODAY, at: today });
    if (rows.length <= NAMED)
      return rows.map(({ f, w }) => ({
        key: `${tag}-${f.id}`, tag: "families", cue: many.cue, title: w.words, href: `/setup/families/${f.id}`, classes: [], about: [{ words: `${f.name ?? "Unnamed"} family` }], when: when(w),
        step: { say: w.next.say, kind: w.next.act, href: w.next.href, chat: w.next.chat }, attrs: { "data-family-need": tag },
      }));
    const href = `/setup/families?show=${tag}`;
    const first = inOrder(rows.map(({ f, w }) => ({ key: f.id, tag: "families", title: "", href: null, classes: [], when: when(w), step: null })))[0].when;
    return [{
      key: `families-${tag}`, tag: "families", cue: many.cue, title: tag === "book" ? `${month} ${many.title}` : many.title, href, classes: [], about: [{ words: `${rows.length} families` }],
      when: first.rank === 0 ? { ...first, words: "Late" } : first, step: { say: "See families", kind: "check", href }, attrs: { "data-family-need": tag },
    }];
  });

const groupOf = (k: Kind) => TODO_GROUPS.find((g) => g.kinds.includes(k));
/** Work on a class's papers, topics and notes. An educator has a line for each kind and class; a leader, who sees every class, a line for each kind. A line of several
 *  opens them on the right (`at`), each with its own action. Recording a note is on each lesson above, so it is no line here. */
export function workNeeds(tasks: readonly Task[], leader: boolean, at: (key: string) => string): Need[] {
  const by = new Map<string, { classes: string[]; tasks: Task[] }>();
  for (const t of tasks)
    if (t.kind !== "skill" && t.kind !== "record")
      for (const c of leader || !t.sections.length ? [""] : t.sections) {
        // a key is what `?open=` carries (components/detail-panel.tsx parseOpen: letters, digits, "_", "~", "." and "-")
        const key = `${t.kind}~${c.replace(/[^\w.-]/g, "_")}`;
        const had = by.get(key);
        by.set(key, { classes: [...new Set([...(had?.classes ?? []), ...(c ? [c] : t.sections)])], tasks: [...(had?.tasks ?? []), t] });
      }
  return [...by].map(([key, { classes, tasks: ts }]): Need => {
    const [first] = ts;
    const { kind } = first;
    const group = groupOf(kind);
    const many = kind === "note" ? count(ts.length, "note") : count(ts.length, ...(group?.of ?? (["item", "items"] as const)));
    const row: WaitRow = { key, what: KINDS[kind].what, many, state: first.state, go: first.action, href: first.href, home: group?.home ?? "/my-day", tasks: ts };
    const rank = KINDS[kind].rank;
    return {
      key, tag: "classes", tile: TILE[kind], title: KINDS[kind].what, href: at(key), row, classes, about: group?.of[0] === "class" ? [] : [{ words: many }], when: rank === 0 ? TODAY : rank === 1 ? WEEK : READY,
      step: ts.length > 1 && leader ? { say: `See all ${ts.length}`, kind: "check", href: at(key) } : { say: first.action, kind: JOB[kind] ?? "check", href: first.href },
      attrs: { "data-card-kind": kind, "data-card-class": classes.length === 1 ? classes[0] : "", "data-n": String(ts.length) },
    };
  });
}

/** The school's own counts, each opening the page that settles it. */
export const schoolNeeds = (waits: readonly SchoolWait[], door: (w: SchoolWait) => string | null): Need[] =>
  waits.map((w) => {
    const href = door(w);
    const urgency = SCHOOL_URGENCY[w.key];
    return {
      key: `school-${w.key}`, tag: "classes", tile: w.key === "late" ? "note" : w.key === "materials" ? "activity" : "period", title: w.what, href, classes: [], about: [{ words: w.many }],
      when: w.key === "late" ? { rank: 0, words: "Late" } : urgency === 0 ? TODAY : urgency === 1 ? WEEK : { rank: 4, words: "Last week" }, step: href ? { say: w.go, kind: "check", href } : null, attrs: { "data-card-kind": `school-${w.key}`, "data-card-class": "", "data-n": String(w.n) },
    };
  });

/** Staff claims waiting for this person's yes, and the ones to pay (ADR 0322). */
export const claimNeeds = (claims: { approve: number; pay: number } | null): Need[] =>
  ([["approve", "Staff claims to approve", "Look and approve", "sign"], ["pay", "Staff claims to pay", "Pay", "pay"]] as const).flatMap(([k, title, say, kind]) =>
    claims?.[k] ? [{ key: `claims-${k}`, tag: "staff" as const, cue: "claims" as const, title, href: `/money/${k}`, classes: [], about: [{ words: count(claims[k], "claim") }], when: WEEK, step: { say, kind, href: `/money/${k}` }, attrs: { "data-claims": k } }] : [],
  );

/** What the person asked of others, still open. */
export const askedNeeds = (tasks: readonly TaskLine[] | null, today: string): Need[] =>
  (tasks ?? []).map((t) => ({
    key: `asked-${t.id}`, tag: "jobs", cue: t.event_id ? "eventTask" : "task", title: t.title, href: `/work/tasks/${t.id}`, classes: [], urgent: t.urgent,
    about: [{ words: t.owner ? `For ${t.owner}` : "No one yet" }, ...(t.state === "doing" ? [{ words: "Doing" }] : t.state === "waiting" ? [{ words: "Waiting" }] : [])],
    when: whenOn(t.due_on, today, t.due_time), step: null, attrs: { "data-asked": t.id },
  }));

/** What was finished, a line for each kind and class, the latest first. */
export function doneNeeds(done: readonly Finished[]): Need[] {
  const by = new Map<string, Finished>();
  for (const f of done) {
    const k = `${f.kind}|${f.section}`;
    const had = by.get(k);
    by.set(k, { ...f, n: (had?.n ?? 0) + f.n, at: had && had.at > f.at ? had.at : f.at });
  }
  return [...by.values()].sort((a, b) => b.at.localeCompare(a.at)).map((f) => ({
    key: `done-${f.kind}-${f.section}`, tag: "classes", tile: f.kind in TILE ? TILE[f.kind as Kind] : "period", title: DONE_WORDS[f.kind], href: doneHome(f.kind), classes: f.section ? [f.section] : [],
    about: [{ words: String(f.n) }], when: { rank: 3, words: dateWords(f.at.slice(0, 10)), at: f.at }, step: null, attrs: { "data-done-kind": f.kind },
  }));
}

/** The row's classes as the page says them. */
export const classesOf = (n: Need) => [...new Map(n.classes.map((c) => [saidClass(c).label, saidClass(c)])).values()];

/** What the list is cut by. Asked by me and Done this week are lists of their own, read when chosen. */
export const TAGS = ["all", "late", "families", "classes", "staff", "jobs", "asked", "done"] as const;
export type Tag = (typeof TAGS)[number];
export const TAG_WORDS: Record<Tag, string> = { all: "All", late: "Late", families: "Families", classes: "Classes", staff: "Staff", jobs: "My jobs", asked: "Asked by me", done: "Done this week" };
export const underTag = (needs: readonly Need[], tag: Tag) => (tag === "late" ? needs.filter((n) => n.when.rank === 0) : tag === "all" || tag === "asked" || tag === "done" ? [...needs] : needs.filter((n) => n.tag === tag));
/** The tag an address asks for; the ones My day's tabs had (`show=onme&type=`, `show=work&lane=done`: phone alerts, messages and bookmarks) still open what they named. */
export function tagOf(q: Record<string, string | undefined>): Tag {
  const named = TAGS.find((t) => t === q.tag);
  if (named) return named;
  if (q.lane === "done") return "done";
  return q.type === "parents" ? "families" : q.type === "papers" ? "classes" : q.type === "tasks" || q.type === "duties" ? "jobs" : "all";
}
