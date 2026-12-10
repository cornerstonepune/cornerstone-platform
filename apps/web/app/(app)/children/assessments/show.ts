import { TABLE_ROW_LIMIT } from "@/lib/ux-rules";

// What the Assessments table shows (Nimish, 10 Dec 2026, on live: "never ending tables", "multiple tables stacked"): one grade at a time,
// one stage tag and one topic tag, each with its count, over ONE flat table, most urgent first and never longer than the page's limit.
// Pure: the page hands it the rows and how to read them, so the rules here are tested without a database.

/** The stage tags, in the order they are shown: what needs the educator, then what waits on someone else, then what is done. */
export const SHOW = {
  needs: "Needs you",
  check: "To check",
  signoff: "To sign off",
  approve: "To approve",
  print: "Waits for print",
  upload: "With the children",
  reading: "Being read",
  results: "Results in",
  all: "Every paper",
} as const;
export type Show = keyof typeof SHOW;

/** The stages that need the educator, most urgent first: a row of these comes before any other. */
const URGENT = ["check", "signoff", "approve", "print", "upload", "reading", "results"];
const NEEDS = new Set(["check", "signoff", "approve"]);

/** The most rows the table shows: the rest are reached by a narrower tag or week, never by opening a group inside the table. */
export const SHOWN_MAX = TABLE_ROW_LIMIT;

const inShow = (show: Show, kind: string) => show === "all" || (show === "needs" ? NEEDS.has(kind) : kind === show);

export function pick<R>(
  rows: readonly R[],
  o: {
    grade?: string;
    show?: string;
    topic?: string;
    /** The address narrows to a class, a child, a week or a search: the page then shows every paper of it (most urgent still first). */
    narrowed?: boolean;
    /** Every row asked for by name ("Show all", `?rows=all`): the cap lifted for this one look. */
    every?: boolean;
    gradeOf: (r: R) => string;
    topicOf: (r: R) => string;
    kindOf: (r: R) => string;
    /** The grades of the person's own classes: the page opens on the first that has a paper. */
    own: readonly string[];
    gradeOrd: (g: string) => number;
    topicOrd: (t: string) => number;
  },
) {
  const grades = [...new Set(rows.map(o.gradeOf))].sort((a, b) => o.gradeOrd(a) - o.gradeOrd(b));
  const needsIn = (g: string) => rows.some((r) => o.gradeOf(r) === g && NEEDS.has(o.kindOf(r)));
  // never every grade at once: the address's, else the person's own, else the first that needs them, else the first
  const grade = (o.grade && grades.includes(o.grade) ? o.grade : undefined) ?? o.own.find((g) => grades.includes(g)) ?? grades.find(needsIn) ?? grades[0] ?? "";
  const inGrade = rows.filter((r) => o.gradeOf(r) === grade);
  const show: Show = o.show && o.show in SHOW ? (o.show as Show) : o.narrowed ? "all" : "needs";
  const topic = o.topic && inGrade.some((r) => o.topicOf(r) === o.topic) ? o.topic : undefined;
  const count = (rs: readonly R[], f: (r: R) => boolean) => rs.filter(f).length;
  const gradeCounts = new Map(grades.map((g) => [g, count(rows, (r) => o.gradeOf(r) === g && inShow(show, o.kindOf(r)))]));
  const byTopic = inGrade.filter((r) => !topic || o.topicOf(r) === topic);
  const showCounts = new Map((Object.keys(SHOW) as Show[]).map((s) => [s, count(byTopic, (r) => inShow(s, o.kindOf(r)))]));
  const byShow = inGrade.filter((r) => inShow(show, o.kindOf(r)));
  const topics = [...new Set(inGrade.map(o.topicOf))].sort((a, b) => o.topicOrd(a) - o.topicOrd(b));
  const topicCounts = new Map(topics.map((t) => [t, count(byShow, (r) => o.topicOf(r) === t)]));
  // most urgent first; within a stage the order the rows came in (newest first)
  const rank = (r: R) => { const i = URGENT.indexOf(o.kindOf(r)); return i < 0 ? URGENT.length : i; };
  const all = byShow.filter((r) => !topic || o.topicOf(r) === topic).map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r);
  return {
    grade, grades, gradeCounts, needsIn,
    show, showCounts,
    topic, topics, topicCounts,
    shown: o.every ? all : all.slice(0, SHOWN_MAX),
    hidden: o.every ? 0 : Math.max(0, all.length - SHOWN_MAX),
    total: all.length,
  };
}
