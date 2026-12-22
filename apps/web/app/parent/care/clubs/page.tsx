import type { ReactNode } from "react";
import { ParentFrame, ParentHead } from "@/components/parent-frame";
import { ParentGo, ParentGos } from "@/components/parent-go";
import { Avatar } from "@/components/avatar";
import { CueRow } from "@/components/cue";
import { Notice } from "@/components/parts";
import { StatusChip } from "@/components/status-chip";
import { WeekStrip } from "@/components/week-strip";
import { sql } from "@/lib/db";
import { rs } from "@/lib/money-format";
import { parentPage } from "@/lib/parent-session";
import { schoolToday } from "@/lib/school-clock";
import { careCampus, careCampusWords } from "../../data";
import { CareHelp } from "../care-help";
import { setClub } from "./actions";
import { ClubButton } from "./club-button";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
type Session = { weekday: number; starts_at: string; ends_at: string };
type ClubRow = {
  child_id: string;
  club_id: string;
  club: string;
  min_age_months: number;
  monthly_fee: string;
  sessions: Session[];
  join_month: string;
  old_enough: boolean;
  no_birthday: boolean;
  is_full: boolean;
  place_id: string | null;
  to_month: string | null;
  stop_month: string | null;
  /** the child had it last month and nobody has joined it for this one (ADR 0284) */
  suggested: boolean;
};

const DAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri"];
const real = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const monthName = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
const dayMonth = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).replace("Sept", "Sep");
/** The 1st of the month after (by) `n` months from a "YYYY-MM-DD" day, as text. */
const monthAfter = (day: string, n: number) => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
const clock = (t: string) => `${Number(t.slice(0, 2)) % 12 || 12}:${t.slice(3, 5)}`;

/** "Tue, Thu 3:00–4:00": days that share one time are one group, groups are joined by "; ". */
function whenWords(sessions: Session[]): string {
  return [...timeGroups(sessions)].map(([time, days]) => `${days.join(", ")} ${time}`).join("; ");
}

/** The words beside the week strip: the strip already shows the days, so one shared time is just "3:00–4:00". */
function stripWords(sessions: Session[]): string {
  const groups = timeGroups(sessions);
  return groups.size === 1 ? [...groups.keys()][0] : whenWords(sessions);
}

function timeGroups(sessions: Session[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const s of sessions) {
    const k = `${clock(s.starts_at)}–${clock(s.ends_at)}`;
    groups.set(k, [...(groups.get(k) ?? []), DAYS[s.weekday]]);
  }
  return groups;
}

const REFUSED = {
  age: "That club is for older children: nothing was changed.",
  birthday: "The school has no birthday on record for your child, so a club cannot be joined yet. Please message the school on WhatsApp.",
  full: "That club is full: nothing was changed.",
  failed: "That could not be done: nothing was changed.",
} as const;

/** `?refused=` → its sentence, or null. The closed sentence uses `month` and `on` only when each is a real day. */
function refusal(q: Record<string, string | undefined>): string | null {
  const code = q.refused;
  if (code === "closed") {
    const said = real(q.month) && real(q.on) ? `${monthName(q.month)} club places closed on ${dayMonth(q.on)}.` : "Club places have closed.";
    return `${said} To join or stop a club, message the school on WhatsApp.`;
  }
  return code !== undefined && Object.hasOwn(REFUSED, code) ? REFUSED[code as keyof typeof REFUSED] : null;
}

/** The child's place and what can be done with it, in one cell: "In it" (to a month when it ends) beside its Stop button,
 *  or the Join button, or why a club can't be joined. A button shows the short month; its name says the whole month. */
function placeCell(r: ClubRow): ReactNode {
  const form = (child: string, month: string, join: boolean, words: string) => (
    <form action={setClub}>
      <input type="hidden" name="child" value={child} />
      <input type="hidden" name="club" value={r.club_id} />
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="join" value={String(join)} />
      <ClubButton name={words}>{words.replace(/(\w{3})\w+$/, "$1")}</ClubButton>
    </form>
  );
  if (r.place_id && r.to_month) return <StatusChip state="approved" words={`In it to ${monthName(r.to_month)}`} compact />;
  if (r.place_id) {
    const stop = r.stop_month ?? r.join_month;
    return (
      <span className="inline-flex flex-wrap items-center gap-[var(--space-2)]">
        <StatusChip state="approved" words="In it" compact />
        {form(r.child_id, stop, false, `Stop after ${monthName(monthAfter(stop, -1))}`)}
      </span>
    );
  }
  if (!r.old_enough && r.no_birthday) return <span className="text-[var(--ink-muted)]">Birthday not on record</span>;
  if (!r.old_enough) return <span className="text-[var(--ink-muted)]">From age {Math.floor(r.min_age_months / 12)}</span>;
  if (r.is_full) return <span className="text-[var(--ink-muted)]">Full for {monthName(r.join_month)}</span>;
  const join = form(r.child_id, r.join_month, true, `Join from ${monthName(r.join_month)}`);
  if (!r.suggested) return join;
  return (
    <span className="inline-flex flex-wrap items-center gap-[var(--space-2)]">
      {join}
      <StatusChip state="waiting" words={`Had it in ${monthName(monthAfter(r.join_month, -1))}`} compact />
    </span>
  );
}

/** One club for one child: its ball and name, the days it meets, what a month costs, and the one thing to do. */
function ClubLine({ r }: { r: ClubRow }) {
  return (
    <li className="b-club">
      <CueRow cue="club" title={r.club}>
        <WeekStrip days={[...new Set(r.sessions.map((x) => x.weekday))]} words={stripWords(r.sessions)} said="Meets" />
      </CueRow>
      <span className="text-right">
        <b className="num">{rs(r.monthly_fee)}</b> <span className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">a month</span>
      </span>
      <span className="b-club-do">{placeCell(r)}</span>
    </li>
  );
}

// SO-care frame 7, /parent/care/clubs (drawing design/wireframes/SO-care.html; ADR 0157, ADR 0170): per child of the family,
// the school's clubs with their times and monthly fee, the child's places, and a form to join or stop. Money is only in the
// database (`club_charge` through `pii.parent_club`): the page shows `monthly_fee` and charges nothing itself.
export default async function ParentClubsPage({ searchParams }: Props) {
  const q = await searchParams;
  const me = await parentPage();
  const [children, rows, at, today] = await Promise.all([
    sql<{ child_id: string; first_name: string; last_name: string }[]>`select child_id, first_name, last_name from pii.parent_children(${me.id})`,
    sql<ClubRow[]>`select child_id, club_id, club, min_age_months, monthly_fee::text, sessions, join_month::text, old_enough, no_birthday, is_full, place_id, to_month::text, stop_month::text, suggested from pii.parent_clubs(${me.id})`,
    careCampus(),
    schoolToday(),
  ]);
  const refused = refusal(q);
  const suggested = rows.find((r) => r.suggested);

  return (
    <ParentFrame me={me} trail={[["Fees", "/parent/pay"], ["Clubs"]]}>
      <ParentHead title="After-school clubs" cue="club" />
      {at ? <Notice tone="bamboo">{careCampusWords(at, today)}</Notice> : null}
      {refused ? (
        <Notice tone="terracotta" alert>
          {refused}
        </Notice>
      ) : null}
      {rows.length === 0 ? <p className="text-[var(--ink-muted)]">No clubs are open yet. When the school opens them, each child&apos;s clubs show here to join.</p> : null}
      {suggested ? <Notice tone="bamboo">Last month&apos;s clubs are marked. Nothing is joined or charged for {monthName(suggested.join_month)} until you press Join.</Notice> : null}
      <div className="grid max-w-180 gap-[var(--space-3)]">
        {rows.some((r) => r.place_id) ? (
          <ParentGos>
            <ParentGo cue="fees" href="/parent/pay">See your total and how to pay</ParentGo>
          </ParentGos>
        ) : null}
        {children.map((c) => {
          const theirs = rows.filter((r) => r.child_id === c.child_id);
          return theirs.length ? (
            <section key={c.child_id} aria-label={`${c.first_name}'s clubs`} className="card grid gap-[var(--space-3)]">
              <h2 className="flex items-center gap-[var(--space-2)] text-[length:var(--text-title-section)] font-semibold">
                <Avatar name={`${c.first_name} ${c.last_name}`} />
                {c.first_name}
              </h2>
              <ul>
                {theirs.map((r) => (
                  <ClubLine key={r.club_id} r={r} />
                ))}
              </ul>
            </section>
          ) : null;
        })}
      </div>
      <CareHelp />
    </ParentFrame>
  );
}
