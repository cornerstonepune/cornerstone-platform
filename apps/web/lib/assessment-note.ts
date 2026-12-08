import { sql } from "./db";
import { EngineDown, engineGet } from "./engine";

// The assessment note as the engine keeps it (ADR 0182, packages/engine/engine/api/routes/assessment_note.py): three parts of
// bullets, the child's name left as [child] so no model and no stored row holds it.
export const PARTS = ["where_now", "effort_next", "at_home"] as const;
export type Part = (typeof PARTS)[number];
export const HEADS = (name: string): Record<Part, string> => ({
  where_now: `Where ${name} is`,
  effort_next: "Where the effort goes next",
  at_home: "One thing to try at home",
});
export type NoteRow = {
  id: string;
  words: Record<Part, string[]>;
  approved_by: string | null;
  approved_at: string | null;
  edited_by: string | null;
  out_of_date: boolean;
};
export type Got = { note: NoteRow | null; ready: boolean; signedOff: boolean };

const UUID = /^[0-9a-f-]{36}$/;
export const noteUrl = (child: string, key: string) => `/child/${child}/assessment/${encodeURIComponent(key)}/note` as const;

/** A child's newest note of one assessment, or why it could not be read. */
export async function loadNote(child: string, key: string): Promise<Got | string> {
  try {
    const r = await engineGet(noteUrl(child, key));
    if (!r.ok) return `The engine could not find the note (${r.status}).`;
    const j = (await r.json()) as { note: NoteRow | null; facts: unknown; ready: boolean };
    return { note: j.note, ready: j.ready, signedOff: j.facts != null };
  } catch (e) {
    return e instanceof EngineDown ? e.message : "The engine could not find the note.";
  }
}

/** The run writing notes, or null when the engine cannot say. */
export async function runOf(run: string | undefined): Promise<{ status: string; error: string | null } | null> {
  if (!run || !UUID.test(run)) return null;
  try {
    const r = await engineGet(`/runs/${run}`);
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

/** What each refusal means, in the words of the page it lands on. */
export const WHY: Record<string, string> = {
  "409": "Nothing was changed: no answer has been signed off yet, the note was approved or replaced, or its answers changed while this page was open. Read the note below.",
  "503": "The writer could not be reached, or today's budget for it is spent. Nothing was changed.",
  down: "The engine is not answering. Nothing was changed.",
};

/** Where the class's notes stand, from the database alone (the engine is only for actions): each child's newest note of the assessment is approved or waiting;
 *  a child with none is still to write. Whether a note is out of date needs the facts, so the child's page says so. */
export async function classNotes(key: string, children: readonly string[]) {
  if (!children.length) return { approved: 0, waiting: 0, toWrite: 0, ready: false };
  const [rows, [w]] = await Promise.all([
    sql<{ approved: boolean }[]>`
      select distinct on (child_id) approved_by is not null as approved from parent_note
      where assessment_key = ${key} and child_id = any(${children as string[]}::uuid[]) order by child_id, created_at desc`,
    sql<{ ready: boolean }[]>`select exists (select 1 from prompt where purpose = 'assessment_note' and active) as ready`,
  ]);
  const approved = rows.filter((r) => r.approved).length;
  return { approved, waiting: rows.length - approved, toWrite: children.length - rows.length, ready: w.ready };
}
