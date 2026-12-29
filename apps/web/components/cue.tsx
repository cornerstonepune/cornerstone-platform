/** @jsxImportSource react */
// The cues of school work, said without a sentence (DESIGN.md §0 rule 13): four signals, one job each.
//   the tile's COLOUR   which part of school life it is (AREAS: six, never more)
//   the tile's DRAWING  exactly what it is (CUES: one drawing per kind of job and per parent's subject)
//   red, amber, green   how urgent it is, always on a chip with its word (StatusChip), never on a tile
//   the button's colour what a press does (ActionLink / ActionButton)
// A page passes a cue's name and draws nothing itself.
import type { FigureMarks } from "@/lib/figures";
import type { ReactNode } from "react";
import { Avatar } from "@/components/avatar";
import { EntityLink } from "@/components/entity-link";
import { Icon, type IconName } from "@/lib/icons";
import { LEARNING, type LearningKind } from "@/lib/loop-words";

/** Part of school life → its colour (blocks.css `[data-area]`). */
export type Area = "teach" | "care" | "papers" | "parents" | "events" | "run";
export type Cue = { area: Area; icon: IconName; words: string };

export const CUES = {
  // the jobs on My jobs
  task: { area: "run", icon: "checklist", words: "Task" },
  eventTask: { area: "events", icon: "event", words: "Event" },
  talkTask: { area: "care", icon: "one-to-one", words: "1:1" },
  lesson: { area: "teach", icon: "from-school", words: "Lesson" },
  cover: { area: "teach", icon: "cover", words: "Cover" },
  duty: { area: "run", icon: "duty", words: "Duty" },
  register: { area: "care", icon: "register", words: "Attendance" },
  // what Work keeps
  event: { area: "events", icon: "event", words: "Event" },
  playbook: { area: "run", icon: "checklist", words: "Job" },
  document: { area: "papers", icon: "form", words: "Document" },
  // where staff talk: a class's own chat, a group of staff, the board everyone reads
  classChat: { area: "care", icon: "class", words: "Class" },
  room: { area: "teach", icon: "chat", words: "Room" },
  board: { area: "parents", icon: "notices", words: "Staff notices" },
  // the ways the school writes to families
  email: { area: "papers", icon: "email", words: "Email" },
  whatsapp: { area: "care", icon: "whatsapp", words: "WhatsApp" },
  push: { area: "run", icon: "alerts", words: "Phone alert" },
  upload: { area: "papers", icon: "scan", words: "Papers" },
  notes: { area: "papers", icon: "act-sign", words: "Parent notes" },
  // what a parent writes about (the school's ticket types, by code); a type this list does not know is `ticket`
  ticket: { area: "parents", icon: "tickets", words: "Parent" },
  absence: { area: "care", icon: "absent", words: "Absence" },
  pickup: { area: "care", icon: "pickup", words: "Pickup" },
  health: { area: "care", icon: "health", words: "Health" },
  food: { area: "care", icon: "food", words: "Food" },
  belongings: { area: "care", icon: "belongings", words: "Lost item" },
  injury: { area: "care", icon: "incident", words: "Injury" },
  upset: { area: "care", icon: "upset", words: "Upset" },
  peer: { area: "care", icon: "class", words: "Friends" },
  academics: { area: "teach", icon: "from-school", words: "Homework" },
  meeting: { area: "parents", icon: "one-to-one", words: "Meeting" },
  concern: { area: "parents", icon: "ticket-concern", words: "Concern" },
  grievance: { area: "parents", icon: "ticket-grievance", words: "Complaint" },
  photos: { area: "events", icon: "photo", words: "Photos" },
  events: { area: "events", icon: "event", words: "Events" },
  transport: { area: "run", icon: "transport", words: "Bus" },
  uniform: { area: "run", icon: "uniform", words: "Uniform" },
  fees: { area: "run", icon: "money", words: "Fees" },
  daycare: { area: "run", icon: "service-daycare", words: "Daycare" },
  club: { area: "events", icon: "service-club", words: "Club" },
  school: { area: "run", icon: "service-school", words: "School" },
  receipt: { area: "run", icon: "receipts", words: "Receipt" },
  admissions: { area: "run", icon: "admissions", words: "Admissions" },
  // the school's money: its businesses, its legal entities and what the law asks of each (ADR 0281)
  clubs: { area: "events", icon: "service-club", words: "Clubs" },
  shared: { area: "papers", icon: "materials", words: "Shared" },
  entity: { area: "papers", icon: "act-sign", words: "Legal entity" },
  pf: { area: "care", icon: "frozen", words: "Provident fund" },
  esi: { area: "care", icon: "health", words: "State insurance" },
  pt: { area: "run", icon: "receipts", words: "Professional tax" },
  lwf: { area: "care", icon: "class", words: "Labour welfare fund" },
  tds: { area: "run", icon: "claims", words: "Tax deducted" },
  gst: { area: "run", icon: "money", words: "GST" },
  claims: { area: "run", icon: "claims", words: "Staff claim" },
} as const satisfies Record<string, Cue>;
export type CueName = keyof typeof CUES;
/** A parent's ticket type by its code, or the plain parent cue when the school has added a type of its own. */
export const ticketCue = (code: string | null | undefined): CueName => (code && Object.hasOwn(CUES, code) ? (code as CueName) : "ticket");

/** The tile that leads a row: the area's colour, the thing's drawing. Its word is said to a screen reader, unless the words beside it
 *  already say it (`quiet`). */
export function CueTile({ cue, big, quiet }: { cue: CueName; big?: boolean; quiet?: boolean }) {
  const c = CUES[cue];
  return (
    <span data-block="CueTile" data-area={c.area} data-cue={cue} data-big={big ? "" : undefined} className="b-cue" title={quiet ? undefined : c.words}>
      <Icon name={c.icon} size={big ? 24 : 20} />
      {quiet ? null : <span className="sr-only">{c.words}: </span>}
    </span>
  );
}

/** A row's face: the tile, the thing's name, and one line of chips under it. */
export function CueRow({ cue, lead, title, children }: { cue?: CueName; lead?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <span className="b-cuerow" data-block="CueRow">
      {lead ?? (cue ? <CueTile cue={cue} /> : null)}
      <span className="b-cuerow-t">
        <span className="b-cuerow-n">{title}</span>
        {children ? <span className="b-cuerow-m">{children}</span> : null}
      </span>
    </span>
  );
}

/** A small fact beside a row: its drawing and a word or two, in quiet ink. */
export function Fact({ icon, children, marks }: { icon: IconName; children: ReactNode; /** the figure it shows (lib/figures.ts) */ marks?: FigureMarks }) {
  return (
    <span className="b-fact" data-block="Fact" {...marks}>
      <Icon name={icon} size={14} />
      <span>{children}</span>
    </span>
  );
}

/** A day as a leaf of a wall calendar: the month over the number. */
export function DayTile({ date, big }: { date: string; big?: boolean }) {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  const say = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-IN", { ...o, timeZone: "UTC" }).replace("Sept", "Sep");
  return (
    <time dateTime={date.slice(0, 10)} data-block="DayTile" data-big={big ? "" : undefined} className="b-leaf" aria-label={say({ weekday: "long", day: "numeric", month: "long", year: "numeric" })}>
      <span>{say({ month: "short" })}</span>
      <b>{say({ day: "numeric" })}</b>
      {big ? <i>{say({ weekday: "short" })}</i> : null}
    </time>
  );
}

/** Whose it is: initials and the name; nobody yet is an empty dashed place, in amber, because it needs a name. */
export function Who({ id, name, plain }: { id: string | null; name: string | null; plain?: boolean }) {
  if (!name)
    return (
      <span className="b-person" data-block="Who" data-nobody="">
        <i className="b-avatar" aria-hidden="true">
          <Icon name="add-person" size={16} />
        </i>
        Nobody yet
      </span>
    );
  return (
    <span className="b-person" data-block="Who">
      <Avatar name={name} />
      <span>{plain || !id ? name : <EntityLink kind="staff" id={id}>{name}</EntityLink>}</span>
    </span>
  );
}

export type Work = "todo" | "doing" | "waiting" | "done";
const WORK: Record<Work, { icon: IconName; words: string; state: string }> = {
  todo: { icon: "to-do", words: "To do", state: "quiet" },
  doing: { icon: "doing", words: "Doing", state: "wait" },
  waiting: { icon: "late", words: "Waiting", state: "wait" },
  done: { icon: "done", words: "Done", state: "ok" },
};
/** Where a task has got to, as the mark that leads it: an empty ring, a half ring, an hourglass, a green tick; red when its day has passed. */
export function WorkMark({ state, late }: { state: Work; late?: boolean }) {
  const w = WORK[state];
  return (
    <span className="b-mark" data-block="WorkMark" data-state={late && state !== "done" ? "late" : w.state} data-work={state} title={w.words}>
      <Icon name={w.icon} size={22} />
      <span className="sr-only">{w.words}: </span>
    </span>
  );
}

/** Done, late and still to go, as one bar with its figures. */
export function WorkBar({ done, late, of }: { done: number; late: number; of: number }) {
  const part = (n: number) => ({ "--n": n }) as React.CSSProperties;
  const said = [`${done} of ${of} done`, late ? `${late} late` : ""].filter(Boolean).join(", ");
  return (
    <span className="b-workbar" data-block="WorkBar">
      <span className="b-workbar-t" role="img" aria-label={said}>
        {done ? <i data-state="ok" style={part(done)} /> : null}
        {late ? <i data-state="late" style={part(late)} /> : null}
        {of - done - late > 0 ? <i data-state="quiet" style={part(of - done - late)} /> : null}
      </span>
      <span className="b-workbar-n" aria-hidden="true">
        <b>{done}</b>/{of}<i> done</i>
      </span>
    </span>
  );
}

/** A person's initials as the lead of a row, the size of a tile. */
export function Face({ name }: { name: string | null }) {
  return (
    <span className="b-face" data-block="Face">
      <Avatar name={name ?? "Unnamed"} />
    </span>
  );
}

/** The top of one thing's page: its big tile, then its few facts as chips and its bar. */
export function Band({ lead, label, children }: { lead: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="b-glance" data-block="Band" role="group" aria-label={label}>
      {lead}
      <span className="b-glance-t">{children}</span>
    </div>
  );
}

/** How a job is done: what to do beside what never to do, each line with its tick or its cross. */
export function DosDonts({ dos, donts }: { dos: readonly string[]; donts: readonly string[] }) {
  const part = (title: string, state: string, icon: IconName, lines: readonly string[]) =>
    lines.length ? (
      <div data-state={state}>
        <h4>{title}</h4>
        <ul>
          {lines.map((t, i) => (
            <li key={i}>
              <Icon name={icon} size={18} />
              {t}
            </li>
          ))}
        </ul>
      </div>
    ) : null;
  if (!dos.length && !donts.length) return null;
  return (
    <div className="b-dos" data-block="DosDonts">
      {part("Do", "ok", "confirm", dos)}
      {part("Don't", "late", "close", donts)}
    </div>
  );
}

/** The school days of a week as five marks, the days it falls on filled and today ringed; Saturday shows only when it is one. */
export function WeekDots({ days, today }: { days: readonly number[]; today: number }) {
  const said = days.map((n) => WEEKDAYS[n]).join(", ");
  return (
    <span className="b-wkdots" data-block="WeekDots" role="img" aria-label={said}>
      {[1, 2, 3, 4, 5, 6, 7].filter((n) => n < 6 || days.includes(n)).map((n) => (
        <i key={n} data-on={days.includes(n) ? "" : undefined} data-today={n === today ? "" : undefined}>
          {WEEKDAYS[n].slice(0, n === 4 || n > 5 ? 2 : 1)}
        </i>
      ))}
    </span>
  );
}
const WEEKDAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** What was learnt, as coloured notes side by side (they slide on a phone): green worked, red broke, amber change next time. */
export function Notes({ children, ...rest }: { children: ReactNode; "data-last-time"?: string }) {
  return (
    <ul className="b-learns" data-block="Notes" {...rest}>
      {children}
    </ul>
  );
}
export function Note({ kind, by, act, children, ...rest }: { kind: LearningKind; by: string; act?: ReactNode; children: ReactNode; "data-learning"?: string; "data-last-learning"?: string }) {
  const k = LEARNING[kind];
  return (
    <li className="b-learn" data-block="Note" data-state={k.tone} {...rest}>
      <span className="b-learn-h">
        <Icon name={k.icon} size={18} />
        {k.title}
      </span>
      <span className="b-learn-w">{children}</span>
      <span className="b-learn-f">
        <Fact icon="child">{by}</Fact>
        {act}
      </span>
    </li>
  );
}
