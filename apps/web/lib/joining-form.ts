import { sql } from "@/lib/db";
import { school } from "@/lib/queries-coordinator";

// The joining form (ADR 0231): the questions are the school's words, in config `joining_form.parts`; this file only reads
// them and the answers through the doors in migration 20270416090000. Never a select from `pii.joining_form`.

export type QuestionKind = "text" | "long" | "yesno" | "choice" | "multi" | "phone" | "pin" | "email";
export type Question = { key: string; label: string; kind: QuestionKind; hint?: string; options?: string[]; required?: boolean; when?: string };
/** `seen`: everyday (anyone who can open the child), growing (right `child_health`), family (right `families`). */
export type Part = { code: string; title: string; minutes?: number; seen: "everyday" | "growing" | "family"; optional?: boolean; hint?: string; questions: Question[] };
export type Questions = { declaration: string; whatsapp?: string; parts: Part[] };
export type Answer = string | boolean | string[];
export type Answers = Record<string, Answer>;

/** `{name}` in the school's words, as the child's first name. */
export const named = (words: string, name: string) => words.replaceAll("{name}", name);

/** Whether a saved part says everything it needs (as the database's `internal.joining_form_complete`). */
export function complete(part: Part, a: Answers | undefined): boolean {
  if (!a) return false;
  return part.questions.every((q) => {
    const needed = q.when ? a[q.when] === true : Boolean(q.required);
    if (!needed) return true;
    const v = a[q.key];
    return q.kind === "yesno" ? typeof v === "boolean" : Array.isArray(v) ? v.length > 0 : typeof v === "string" && v.trim() !== "";
  });
}

/** An answer as a person reads it: Yes/No, a list joined, the words. Empty: null. */
export function answerWords(v: Answer | undefined): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) return v.length ? v.join(", ") : null;
  return v.trim() || null;
}

export type ParentForm = {
  asked: boolean;
  first: string;
  questions: Questions;
  parts: Record<string, { answers: Answers; saved_at: string }>;
  signedAt: string | null;
  signedName: string | null;
  held: Held;
};
export type FamilyParent = { name: string; phone: string | null; email: string | null; relation: string };
export type Held = { languages: string[]; parents: FamilyParent[] };

/** A part starts from what the school already holds, so a parent only fills what is missing (saved answers always win):
 *  the child's home languages, the family's parents as the first emergency contacts, and the mother's and father's
 *  name, mobile and email (by the parent's relation). */
export function prefill(code: string, held: Held, part: Part): Answers {
  const out: Answers = {};
  const parents = [...held.parents].sort((a, b) => Number(b.relation === "mother") - Number(a.relation === "mother"));
  if (code === "child") {
    const opts = part.questions.find((q) => q.key === "languages_home")?.options ?? [];
    const langs = held.languages.filter((l) => opts.includes(l));
    if (langs.length) out.languages_home = langs;
  }
  if (code === "contacts")
    parents.filter((p) => p.phone).slice(0, 2).forEach((p, i) => {
      out[`c${i + 1}_name`] = p.name;
      if (p.relation) out[`c${i + 1}_relation`] = p.relation[0].toUpperCase() + p.relation.slice(1);
      out[`c${i + 1}_phone`] = p.phone!;
    });
  if (code === "home")
    for (const who of ["mother", "father"]) {
      const p = parents.find((x) => x.relation === who);
      if (!p) continue;
      if (p.name) out[`${who}_name`] = p.name;
      if (p.phone) out[`${who}_phone`] = p.phone;
      if (p.email) out[`${who}_email`] = p.email;
    }
  return out;
}

/** `pii.parent_joining_form(parent, child)`: null when the child is not the parent's. */
export async function parentForm(parent: string, child: string): Promise<ParentForm | null> {
  if (!/^[0-9a-f-]{36}$/i.test(child)) return null;
  const [r] = await sql<{ asked_at: string | null; parts: ParentForm["parts"]; signed_at: string | null; signed_name: string | null; first_name: string; questions: Questions | null; held: Held | null }[]>`
    select asked_at::text, parts, signed_at::text, signed_name, first_name, questions, held from pii.parent_joining_form(${parent}, ${child}::uuid)`;
  if (!r || !r.questions) return null;
  return { asked: r.asked_at !== null, first: r.first_name, questions: r.questions, parts: r.parts ?? {}, signedAt: r.signed_at, signedName: r.signed_name, held: r.held ?? { languages: [], parents: [] } };
}

/** The parts still to fill for the Home card: needed parts not saved, in order. */
export function stillToFill(f: ParentForm): Part[] {
  return f.questions.parts.filter((p) => !p.optional && !complete(p, f.parts[p.code]?.answers));
}

export type StaffRow = { part: string | null; answers: Answers | null; saved_at: string; saved_by: string | null; kind: "part" | "sign" };

/** `public.joining_form_of(child, actor)`: the saved parts this person may see (by their rights), oldest first, and the
 *  signatures; the read is logged. Superseded saves are in it too, so the page can show what changed. */
export async function staffForm(child: string, actor: string): Promise<{ questions: Questions | null; rows: StaffRow[] }> {
  const [rows, [cfg]] = await Promise.all([
    sql<StaffRow[]>`select part, answers, saved_at::text, saved_by, kind from public.joining_form_of(${child}::uuid, ${actor})`,
    sql<{ value: Questions }[]>`select value from config where key = 'joining_form.parts' and tenant_id = ${school()}`,
  ]);
  return { questions: cfg?.value ?? null, rows: [...rows] };
}

export type FormStatus = { child_id: string; asked_at: string; whatsapp_at: string | null; parts_done: number; parts_needed: number; signed_at: string | null };
/** `public.joining_form_status()` (needs `families`): per child asked, dates and counts, never answers. */
export async function formStatus(): Promise<Map<string, FormStatus>> {
  const rows = await sql<FormStatus[]>`select child_id::text, asked_at::text, whatsapp_at::text, parts_done, parts_needed, signed_at::text from public.joining_form_status()`;
  return new Map(rows.map((r) => [r.child_id, r]));
}
