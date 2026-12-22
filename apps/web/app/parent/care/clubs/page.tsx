import type { ReactNode } from "react";
import Link from "@/components/link";
import { ParentFrame, ParentHead } from "@/components/parent-frame";
import { DataTable } from "@/components/data-table";
import { Notice } from "@/components/parts";
import { ServiceChip } from "@/components/service-chip";
import { StatusChip } from "@/components/status-chip";
import { WeekStrip } from "@/components/week-strip";
import { sql } from "@/lib/db";
import { rs } from "@/lib/money-format";
import { parentPage } from "@/lib/parent-session";
import { schoolToday } from "@/lib/school-clock";
import type { Column } from "@/lib/ux-rules";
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

// widths fit the parent page (58rem) with a Child column: the club's age shows only where it stops a join ("From age 5")
const COLUMNS: Column<ClubRow>[] = [
  { key: "club", label: "Club", width: "15.5rem", value: (r) => r.club, cell: (r) => <ServiceChip service="club" label={r.club} /> },
  {
    key: "when",
    label: "When",
    width: "13.25rem",
    value: (r) => whenWords(r.sessions),
    cell: (r) => <WeekStrip days={[...new Set(r.sessions.map((x) => x.weekday))]} words={stripWords(r.sessions)} said="Meets" />,
  },
  { key: "fee", label: "A month", width: "6.25rem", value: (r) => r.monthly_fee, cell: (r) => rs(r.monthly_fee), num: true },
  { key: "place", label: "Joined", width: "13rem", value: (r) => (r.place_id ? "In it" : "action"), cell: placeCell, keep: true },
];

/** The child a row is for, by first name (the family's surname is the parent's own). */
function childColumn(children: { child_id: string; first_name: string }[]): Column<ClubRow> {
  const name = new Map(children.map((c) => [c.child_id, c.first_name]));
  return { key: "child", label: "Child", width: "7rem", value: (r) => name.get(r.child_id) ?? "", cell: (r) => <strong>{name.get(r.child_id)}</strong> };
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
      <ParentHead title="After-school clubs" line="Each club's days and monthly fee, for each of your children." />
      {at ? <Notice tone="bamboo">{careCampusWords(at, today)}</Notice> : null}
      {refused ? (
        <Notice tone="terracotta" alert>
          {refused}
        </Notice>
      ) : null}
      {rows.length === 0 ? <p className="text-[var(--ink-muted)]">No clubs are open yet. When the school opens them, each child&apos;s clubs show here to join.</p> : null}
      {suggested ? <Notice tone="bamboo">Last month&apos;s clubs are marked. Nothing is joined or charged for {monthName(suggested.join_month)} until you press Join.</Notice> : null}
      {rows.some((r) => r.place_id) ? (
        <p className="mb-[var(--space-3)]">
          <Link href="/parent/pay" className="underline">See your total and how to pay</Link>
        </p>
      ) : null}
      {rows.length === 0 ? null : (
        // one list for the family (ADR 0213, one list per view): each row names its child when there is more than one
        <DataTable
          label="Clubs"
          columns={children.length > 1 ? [childColumn(children), ...COLUMNS] : COLUMNS}
          rows={rows}
          rowKey={(r) => `${r.child_id}-${r.club_id}`}
          limit={rows.length}
          more={{ page: 1, href: () => "/parent/care/clubs" }}
        />
      )}
      <CareHelp />
    </ParentFrame>
  );
}
