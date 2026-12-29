// What the Children screens say, worked out from rows already read (UI-3b). Pure: no database, no React, so a plain test can
// hold every rule. The rules here are computed each time and never stored (buckets, tags, clusters).
import { dateWords } from "./week";

/** The school's colour of a state (`child_state.colour`) is all this file knows of a state: no state code is named here. */
import { PRACTISING, SECURE, UNSEEN, EMERGING, type Bucket, type Look } from "./looks";
export type { Bucket };

/** Green is secure; any other state a child was seen in is practising; no row at all is not seen yet. Never a red segment. */
export const bucketOf = (colour: string | null): Bucket => (colour === null ? UNSEEN : colour === "green" ? SECURE : PRACTISING);

export type Counts = { secure: number; practising: number; unseen: number };

/** A child's standing from the colours of the states they have, against the number of skills anyone in the class was seen on. */
export function countsOf(colours: readonly string[], skillCount: number): Counts {
  const c = { secure: 0, practising: 0, unseen: 0 };
  for (const colour of colours) {
    if (bucketOf(colour) === SECURE) c.secure++;
    else c.practising++; // a seen state that is not secure; not seen is no row, counted below
  }
  c.unseen = Math.max(0, skillCount - c.secure - c.practising);
  return c;
}

export type Row = {
  childId: string;
  roll: string;
  name: string;
  classId: string;
  section: string;
  counts: Counts;
  /** Where the child is today, from the register; null while today is not marked for them. */
  today: "here" | "away" | null;
  /** How many of the class's last school days the child was marked away; null when none of them is marked. */
  away: number | null;
  /** The day of the newest note about the child, null when there is none; undefined when the person may not read the child's notes. */
  lastNote: string | null | undefined;
  /** Notes of the person's own waiting for them to confirm; null where it is not known (the engine did not answer for the class). */
  waiting: number | null;
  /** The skill the child most needs help on, by name only (no mistake, no count), or none. */
  helpOn: string | null;
  /** That skill is one they get wrong again and again (red), not one they are still practising. */
  needsHelp: boolean;
  /** Their newest parent report in one word, and whether it waits on someone; null while there is nothing to write one from. */
  report: { words: string; waits: boolean; done: boolean } | null;
};

/** The tags a class's children are cut by, each over the one table (Nimish, 10 Dec 2026: summaries are tags with counts). */
export const SHOWS = ["help", "quiet", "report"] as const;
export type Show = (typeof SHOWS)[number];

/** Days since a date (whole days), `today` being an ISO date. */
export const daysSince = (iso: string, today: string) => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) / 86_400_000);

/** No note about the child for `days` days or more, or none ever. False where the person may not read their notes: nothing is claimed. */
export const quiet = (r: Pick<Row, "lastNote">, today: string, days: number) => r.lastNote !== undefined && (r.lastNote === null || daysSince(r.lastNote, today) >= days);

/** "for 2 weeks" from the school's own number of days (`children.attention_days`); without one, only a child with no note at all is quiet. */
export const quietWords = (days: number) => (!Number.isFinite(days) ? "No note yet" : days % 7 === 0 ? `No note for ${days / 7} ${days === 7 ? "week" : "weeks"}` : `No note for ${days} days`);

export const inShow = (r: Row, show: Show, today: string, days: number) => (show === "help" ? r.needsHelp : show === "quiet" ? quiet(r, today, days) : Boolean(r.report?.waits));

/** A name or a Sr. No. as a person types it: any part of the name, or the start of the number. */
export const found = (r: Pick<Row, "name" | "roll">, q: string) => {
  const s = q.trim().toLowerCase();
  return !s || r.name.toLowerCase().includes(s) || r.roll.toLowerCase().startsWith(s);
};

/** Sr. No. order: numbers by value, then the rest as text. */
export const byRoll = (a: Pick<Row, "roll">, b: Pick<Row, "roll">) => a.roll.length - b.roll.length || a.roll.localeCompare(b.roll, "en", { numeric: true });

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** The day of the newest note as a teacher would say it: "today", "Mon", then the date; "none yet" when there is none. */
export const noteDay = (iso: string | null, today: string) => {
  if (iso === null) return "none yet";
  const n = daysSince(iso, today);
  return n <= 0 ? "today" : n < 7 ? WEEKDAY[new Date(`${iso}T12:00:00Z`).getUTCDay()] : dateWords(iso);
};

/** The initials of a name, for the disc: first letters of the first two words. */
export const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

export type Place = { id: string; look: Look | null; readyNext: boolean; attention: boolean };
export type Cluster = { key: string; words: string; ids: string[] };

/** Clusters of children who share a place on the chosen skill, computed here from the graph's rows and never by a model. A child may
 *  be in several: secure and ready for the next skill, still practising, not seen on it yet, and not seen for two weeks or more. */
export function clustersOf(places: readonly Place[]): Cluster[] {
  const pick = (f: (p: Place) => boolean) => places.filter(f).map((p) => p.id);
  return [
    { key: "ready", words: "Secure here, ready for the next skill", ids: pick((p) => p.look === SECURE && p.readyNext) },
    { key: "working", words: "Practising here", ids: pick((p) => p.look === PRACTISING) },
    { key: "unseen", words: "Not seen on this skill yet", ids: pick((p) => p.look === null) },
    { key: "attention", words: "Not seen for two weeks or more", ids: pick((p) => p.attention) },
  ];
}

/** The picture's squares grouped by their state on the skill: a child is in exactly one group, the counts sum to the squares. */
export const LOOK_ORDER = [SECURE, PRACTISING, EMERGING, UNSEEN] as const;
export type PictureLook = Bucket;
export function groupByLook<T extends { look: PictureLook }>(cells: readonly T[]): { look: PictureLook; cells: T[] }[] {
  return LOOK_ORDER.map((look) => ({ look, cells: cells.filter((c) => c.look === look) })).filter((g) => g.cells.length > 0);
}

/** The open peek as the address carries it: the class and the Sr. No., never a name. */
export const peekParam = (c: { classId: string; roll: string }) => `${c.classId}:${c.roll}`;
