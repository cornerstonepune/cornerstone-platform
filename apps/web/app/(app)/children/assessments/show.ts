import { TABLE_ROW_LIMIT } from "@/lib/ux-rules";

// What the Assessments table shows (Nimish, 10 Dec 2026, on live: "never ending tables", "multiple tables stacked"): one grade at a time,
// one stage tag (of four, ADR 0249) and one topic tag, each with its count, over ONE flat table, most urgent first and never longer than the page's limit.
// Pure: the page hands it the rows and how to read them, so the rules here are tested without a database.

/** The stage tags, in the order a paper goes through them (Nimish, 17 Dec 2026: "there are just four stages: you make an assessment, you upload
 *  an assessment, you correct the assessment, you publish the results"), then every paper. */
export const SHOW = {
  all: "All",
  make: "Make",
  upload: "Upload",
  check: "Check",
  publish: "Publish",
} as const;
export type Show = keyof typeof SHOW;

/** The stage of a row's next step: made but not yet with the children (approve, print) is Make; with the children or being read, Upload;
 *  answers to mark, Check; marks to sign off, results and parent notes to sign, Publish. */
export const STAGE_OF: Record<string, Exclude<Show, "all">> = {
  approve: "make", print: "make", upload: "upload", reading: "upload", check: "check", signoff: "publish", results: "publish",
};

/** A row's place in the table, most urgent first: what needs the educator (marks, sign-off, approval), then what waits elsewhere. */
const URGENT = ["check", "signoff", "approve", "print", "upload", "reading", "results"];
const NEEDS = new Set(["check", "signoff", "approve"]);

/** The most rows the table shows: the rest are reached by a narrower tag or week, never by opening a group inside the table. */
export const SHOWN_MAX = TABLE_ROW_LIMIT;

const inShow = (show: Show, kind: string) => show === "all" || STAGE_OF[kind] === show;

export function pick<R>(
  rows: readonly R[],
  o: {
    grade?: string;
    show?: string;
    topic?: string;
    /** One type of paper (`kind` in the address): kept though the grade has none of it, so an emailed link says so in words. */
    type?: string;
    /** Every row asked for by name ("Show all", `?rows=all`): the cap lifted for this one look. */
    every?: boolean;
    gradeOf: (r: R) => string;
    topicOf: (r: R) => string;
    kindOf: (r: R) => string;
    typeOf: (r: R) => string;
    /** The grades of the person's own classes: the page opens on the first that has a paper. */
    own: readonly string[];
    gradeOrd: (g: string) => number;
    topicOrd: (t: string) => number;
  },
) {
  const grades = [...new Set(rows.map(o.gradeOf))].sort((a, b) => o.gradeOrd(a) - o.gradeOrd(b));
  const type = o.type || undefined;
  const inType = (r: R) => !type || o.typeOf(r) === type;
  const needsIn = (g: string) => rows.some((r) => o.gradeOf(r) === g && inType(r) && NEEDS.has(o.kindOf(r)));
  // never every grade at once: the address's, else the person's own, else the first that needs them, else the first; a type asked for with no
  // grade opens on a grade that has it
  const held = grades.filter((g) => rows.some((r) => o.gradeOf(r) === g && inType(r)));
  const open = held.length ? held : grades;
  const grade = (o.grade && grades.includes(o.grade) ? o.grade : undefined) ?? o.own.find((g) => open.includes(g)) ?? open.find(needsIn) ?? open[0] ?? "";
  const inGrade = rows.filter((r) => o.gradeOf(r) === grade);
  const show: Show = o.show && o.show in SHOW ? (o.show as Show) : "all";
  const topic = o.topic && inGrade.some((r) => o.topicOf(r) === o.topic) ? o.topic : undefined;
  const count = (rs: readonly R[], f: (r: R) => boolean) => rs.filter(f).length;
  const gradeCounts = new Map(grades.map((g) => [g, count(rows, (r) => o.gradeOf(r) === g && inType(r) && inShow(show, o.kindOf(r)))]));
  const byTopic = inGrade.filter((r) => !topic || o.topicOf(r) === topic);
  const showCounts = new Map((Object.keys(SHOW) as Show[]).map((s) => [s, count(byTopic, (r) => inType(r) && inShow(s, o.kindOf(r)))]));
  const inStage = inGrade.filter((r) => inShow(show, o.kindOf(r)));
  // each type's number is the rows its tag would show: this grade, this stage, this topic
  const types = [...new Set(inGrade.map(o.typeOf))];
  const typeCounts = new Map(types.map((t) => [t, count(inStage, (r) => o.typeOf(r) === t && (!topic || o.topicOf(r) === topic))]));
  const byShow = inStage.filter(inType);
  const topics = [...new Set(inGrade.map(o.topicOf))].sort((a, b) => o.topicOrd(a) - o.topicOrd(b));
  const topicCounts = new Map(topics.map((t) => [t, count(byShow, (r) => o.topicOf(r) === t)]));
  // most urgent first; within a stage the order the rows came in (newest first)
  const rank = (r: R) => { const i = URGENT.indexOf(o.kindOf(r)); return i < 0 ? URGENT.length : i; };
  const all = byShow.filter((r) => !topic || o.topicOf(r) === topic).map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r);
  return {
    grade, grades, gradeCounts, needsIn,
    show, showCounts,
    type, types, typeCounts,
    topic, topics, topicCounts,
    shown: o.every ? all : all.slice(0, SHOWN_MAX),
    hidden: o.every ? 0 : Math.max(0, all.length - SHOWN_MAX),
    total: all.length,
  };
}
