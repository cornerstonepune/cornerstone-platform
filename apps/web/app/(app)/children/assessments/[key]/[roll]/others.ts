import type { State } from "@/components/status-chip";
import { dateWords } from "@/lib/week";
import type { Q } from "./printed";

// The same change offered to the other copies of one paper for all (ADR 0131): what the engine says of it, in the page's words. The engine
// decides who can take it and why not (`w2_print/edit_others.py`); nothing here decides anything.

export type Copy = {
  qr: string;
  child_id: string;
  roll_no: string | null;
  can: boolean;
  why: string;
  given_days: number | null;
  approved: boolean;
  state: "waiting" | "approved" | "printed" | "replaced";
  changed_on: string | null;
  /** The code it replaced, when it has already taken this change. */
  was: string | null;
  withdrew_approval: boolean;
};
export type Others = {
  change: { removed: string[]; added: string[]; at: number | null; withdrew_approval: boolean; uncovered: string[]; questions: Q[] };
  copies: Copy[];
  exposure_days: number;
};

/** One row of the question, as the table shows it. */
export type Row = { qr: string; name: string; roll: string; can: boolean; now: [State, string]; note: string; given: string; approved: boolean };

export const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
/** A question in a sentence: without the line the child writes on, and never long. */
export const inWords = (text: string) => {
  const bare = text.replace(/\s*=\s*(\?|_+)\s*(\([^)]*\))?$/, "").trim();
  return bare.length > 40 ? `${bare.slice(0, 38)}…` : bare;
};
export const KIND_WORDS: Record<string, string> = { practice: "class practice", assessment: "class assessment", focus: "home assessment" };

/** Why a copy has left the screen (the engine's words): its state, its note, and what happened to it while the educator was choosing. */
const LEFT: Record<string, { now: string; note: string; meanwhile: string }> = {
  "Its print was opened.": { now: "printed", note: "Printed: its print was opened.", meanwhile: "was printed" },
  "It was given out.": { now: "given out", note: "Given out.", meanwhile: "was given out" },
  "Answers from it are already uploaded.": { now: "answers uploaded", note: "Answers uploaded.", meanwhile: "had its answers uploaded" },
};

function noteOf(c: Copy, removed: number, lost: boolean): string {
  if (c.can) return "";
  const left = LEFT[c.why];
  if (left) return lost ? left.note.replace(/^Printed:/, "Printed while you were choosing:") : left.note;
  if (c.why.startsWith("No longer holds")) return `No longer holds the ${removed === 1 ? "question" : "questions"} removed${c.changed_on ? `: it was changed on ${dateWords(c.changed_on)}` : ""}.`;
  return c.why;
}

/** The engine's refusal of the whole ("roll 2: Its print was opened.; roll 4: …"), as {roll: why}. */
export const refusedRolls = (lost: string) => new Map([...lost.matchAll(/roll (\S+): (.*?)(?=; roll |$)/g)].map((m) => [m[1], m[2]]));

/** The rows, those that cannot take it first, and among them first the ones lost while the educator was choosing. */
export function rowsOf(o: Others, names: ReadonlyMap<string, string>, lost: ReadonlyMap<string, string>): Row[] {
  return o.copies
    .map((c) => ({
      qr: c.qr,
      name: names.get(c.child_id) ?? `Roll ${c.roll_no ?? ""}`,
      roll: c.roll_no ?? "",
      can: c.can,
      now: (c.state === "waiting" ? ["toApprove", "waiting for approval"] : c.state === "approved" ? ["approved", "approved, not printed yet"] : ["printed", LEFT[c.why]?.now ?? "printed"]) as [State, string],
      note: noteOf(c, o.change.removed.length, lost.has(c.roll_no ?? "")),
      given: c.can && c.given_days != null ? `given this question ${many(c.given_days, "day")} ago` : "",
      approved: c.state === "approved",
    }))
    .sort((a, b) => rank(a, lost) - rank(b, lost));
}
const rank = (r: Row, lost: ReadonlyMap<string, string>) => (lost.has(r.roll) && !r.can ? 0 : r.can ? 2 : 1);

/** The change, in a sentence. */
export function changeWords({ change }: Others): string {
  if (change.added.length) {
    const q = change.questions[0];
    return `The change: 1 question added: ${q.text} (${q.skill ?? q.skill_set} · ${q.level}). Nothing removed.`;
  }
  return `The change: ${many(change.removed.length, "question")} removed (${change.questions.map((q) => inWords(q.text)).join(", ")}). Nothing added.`;
}

/** What to notice, over the table. */
export function takeaway(o: Others, rows: Row[], lost: boolean): string {
  const of = rows.length;
  const can = rows.filter((r) => r.can);
  if (!can.length) return of === 1 ? "The 1 other copy cannot take this change: nothing to tick." : `None of the ${of} other copies can take this change: nothing to tick.`;
  const copies = of === 1 ? "other copy" : "other copies";
  if (lost) return `${can.length} of ${of} ${copies} can still take it.`;
  const part = (n: number, words: string, single: string) => (n ? `; ${n} of those ${can.length} ${n === 1 ? single : words}` : "");
  if (o.change.added.length) return `${can.length} of ${of} ${copies} can take the added question${part(can.filter((r) => r.given).length, `were given it in the last ${o.exposure_days} days`, `was given it in the last ${o.exposure_days} days`)}.`;
  return `${can.length} of ${of} ${copies} can take the same change${part(can.filter((r) => r.approved).length, "are approved now", "is approved now")}.`;
}

/** All or none: which child's copy stopped it, in words. */
export function lostWords(lost: string, of: number, rows: Row[], child: string): string {
  const refused = [...refusedRolls(lost)].map(([roll, why]) => {
    const name = rows.find((r) => r.roll === roll)?.name ?? `Roll ${roll}`;
    const did = LEFT[why]?.meanwhile ?? (why.startsWith("Changed since") ? "was changed" : "");
    return did ? `${name}'s copy ${did} while you were choosing` : `${name}'s copy can no longer take it (${why.replace(/\.$/, "")})`;
  });
  const none = of === 1 ? "so it was not changed" : `so none of the ${of} was changed`;
  return `${refused.length ? `${refused.join("; ")}, ${none}.` : `${lost} None was changed.`} ${child}'s own change stands. Choose again:`;
}
