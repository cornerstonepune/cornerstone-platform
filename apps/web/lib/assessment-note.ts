import { sql } from "./db";
import { EngineDown, engineGetWithin } from "./engine";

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
  /** the hash of the words as stored: what a signature carries (ADR 0196) */
  sha: string;
  /** this note's number among the child's notes of the assessment, 1 the first written */
  version: number;
  edited_by: string | null;
  out_of_date: boolean;
};
export type Got = { note: NoteRow | null; ready: boolean; signedOff: boolean };

// A page waits this long for the engine's note or run; past it the page says so in a sentence and the rest of the report still shows.
const NOTE_WAIT_MS = 5_000;
const UUID = /^[0-9a-f-]{36}$/;
export const noteUrl = (child: string, key: string) => `/child/${child}/assessment/${encodeURIComponent(key)}/note` as const;

/** A child's newest note of one assessment, or why it could not be read. */
export async function loadNote(child: string, key: string): Promise<Got | string> {
  try {
    const r = await engineGetWithin(noteUrl(child, key), NOTE_WAIT_MS);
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
    const r = await engineGetWithin(`/runs/${run}`, NOTE_WAIT_MS);
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

/** What each refusal means, in the words of the page it lands on. */
export const WHY: Record<string, string> = {
  "409": "Nothing was changed: no answer has been signed off yet, the note was signed or replaced, or it or its answers changed while this page was open. Read the note below again.",
  unread: "Not signed: tick that you have read the whole note first.",
  "503": "The writer could not be reached, or today's budget for it is spent. Nothing was changed.",
  down: "The engine is not answering. Nothing was changed.",
};

/** Where the class's notes stand, from the database alone (the engine is only for actions). Each child's newest note of the assessment is approved,
 *  out of date, or waiting for approval; a child with none is still to write. Out of date is decided the way the engine does (w4_close/assessment_note.py
 *  `latest`: the facts a note rests on have changed), approximated here by time: a child's answer on this assessment's papers (paper_assessment, capture not
 *  superseded, item_result confirmed) was confirmed after the note was written. Such a note is never "waiting": it cannot be signed and is written again. */
export async function classNotes(key: string, children: readonly string[]) {
  if (!children.length) return { approved: 0, waiting: 0, stale: 0, toWrite: 0, ready: false };
  const [rows, [w]] = await Promise.all([
    sql<{ approved: boolean; stale: boolean }[]>`
      select approved_by is not null as approved,
             exists (
               select 1 from paper_assessment pa
               join capture c on c.sheet_instance_id = pa.sheet_instance_id and c.superseded_by is null
               join item_result r on r.capture_id = c.id and r.state = 'confirmed'
               where pa.child_id = n.child_id and pa.assessment_key = ${key} and r.confirmed_at > n.created_at
             ) as stale
      from (select distinct on (child_id) child_id, approved_by, created_at from parent_note
            where assessment_key = ${key} and child_id = any(${children as string[]}::uuid[]) order by child_id, created_at desc) n`,
    sql<{ ready: boolean }[]>`select exists (select 1 from prompt where purpose = 'assessment_note' and active) as ready`,
  ]);
  const stale = rows.filter((r) => r.stale).length;
  const approved = rows.filter((r) => r.approved && !r.stale).length;
  return { approved, waiting: rows.length - approved - stale, stale, toWrite: children.length - rows.length, ready: w.ready };
}

/** A signed note, as the report and the parent read it: the three parts with [child] left in, who signed and when. */
export type SignedNote = { words: Record<Part, string[]>; by: string; at: string };

/** Each child's newest SIGNED note of one assessment, read the way the parent's door reads it (`pii.parent_assessment_notes`,
 *  ADR 0196): a newer draft never replaces it, an unsigned note is never shown as signed. From the database alone. */
export async function signedNotes(key: string, children: readonly string[]): Promise<Map<string, SignedNote>> {
  if (!children.length) return new Map();
  const rows = await sql<{ child: string; words: Partial<Record<Part, string[]>> | null; by: string; at: string }[]>`
    select distinct on (child_id) child_id::text as child, (body::jsonb) -> 'draft' as words, approved_by as by, approved_at::text as at
    from parent_note
    where assessment_key = ${key} and child_id = any(${children as string[]}::uuid[]) and approved_by is not null and approved_at is not null
    order by child_id, created_at desc, id desc`;
  return new Map(rows.map((r) => [r.child, { by: r.by, at: r.at, words: Object.fromEntries(PARTS.map((p) => [p, Array.isArray(r.words?.[p]) ? r.words![p]! : []])) as Record<Part, string[]> }]));
}
