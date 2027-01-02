// What waits on the signed-in person in Parents' tickets (ADR 0236), as the menu, the Tickets tab and the bell show it. No database
// here: the frame's client parts read it (lib/tickets.ts `myWaiting` fills it on the server).
import { classSaid } from "./grade-said";

/** Their open tickets nobody has answered, how many are late, and the first few (late first, then due soonest) for the bell. */
export type Waiting = { n: number; late: number; top: { id: string; level: number; late: boolean; reply_due: Date | null; class_label: string | null; type_label: string | null }[] };
export const NO_WAITING: Waiting = { n: 0, late: 0, top: [] };
export const BELL_ROWS = 8;

/** "Grade 1 A" from "class-grade-1-a", "Grade 2 Gurukul" from "class-g2-gurukul", "K2 F" from "class-k2-f"; the office's when there is no class. */
export function classWords(label: string | null): string {
  if (!label) return "Office";
  return label
    .replace(/^class-/, "")
    // a grade is its name on every page, never its code ("g2", "n")
    .replace(/^g(\d+)(?=-|$)/, "grade-$1")
    .replace(/^n(?=-|$)/, "nursery")
    .split("-")
    // a section ("a", "u236a") and K1, K2, PG are all capitals; a campus is a name ("Gurukul")
    .map((w) => (/\d/.test(w) || w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(" ");
}

/** The grade a class label names, as the grade chips know it: "G2" from "class-g2-gurukul" or "class-grade-2-a", "K2" from "class-k2-f". */
export function gradeOfLabel(label: string): string {
  const [a = "", b = ""] = label.replace(/^class-/, "").split("-");
  // a grade said in full is its first letter and its number, if it has one
  return a.length > 4 ? `${a[0].toUpperCase()}${/^\d+$/.test(b) ? b : ""}` : a.toUpperCase();
}

/** A class as every page says it and the grade its chip is coloured by, from whichever name a record holds: "G2 Gurukul", "Grade 2 Gurukul", "class-g2-gurukul". */
export const saidClass = (label: string): { label: string; grade: string } => ({
  label: label.startsWith("class-") ? classWords(label) : classSaid(label),
  grade: gradeOfLabel(label.trim().toLowerCase().replace(/\s+/g, "-")),
});

/** Who answers a type of ticket, in a parent's words (ADR 0263 owner_role; none: the class's own educator). */
const ANSWERS: Record<string, string> = { founder: "the founders", owner: "the founders", ops: "the school office", coordinator: "the coordinator", head: "the head of school" };
export const whoAnswers = (role: string | null, educator: string): string => (role ? (ANSWERS[role] ?? "the school") : educator);
