"use server";

// Work › Playbooks › Draft from last year's files (ADR 0260): the engine reads last year's files and the model proposes a playbook
// (`/work/playbooks/draft`); nothing is saved until the person presses Save, which makes the playbook, its steps and, if asked, the
// files in the Documents library, all in ONE transaction (`together`): if any door refuses, nothing of it is kept. Each action checks
// here, first, the rights Work needs; the database checks again in each door.
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { together } from "@/lib/db";
import { engineSendWithin } from "@/lib/engine";
import { mustHold, requireRight } from "@/lib/rights";
import { refusal } from "@/lib/work";

export type DraftStep = { title: string; role_code: string; days_before: number; instructions: string; dos: string[]; donts: string[] };
export type Draft = { name: string; purpose: string; steps: DraftStep[]; unclear: string[] };
export type Drafted = ({ ok: true } & Draft) | { ok: false; said: string };
export type SavedDraft = { ok: boolean; said: string; id?: string };

/** The site's form takes 4 MB in all (next.config.ts), so one file may be 4 MB only when it is alone. */
const FILES_MOST = 4 * 1024 * 1024 - 64 * 1024;
const FILES_ALL = 8;
const ENDINGS: Record<string, string> = {
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
const ending = (name: string) => (/\.[a-z0-9]+$/i.exec(name)?.[0] ?? "").toLowerCase();

/** The files sent, checked: at most 8, each of a kind the engine reads, each and all within the form's limit; or why not. */
function filesOf(f: FormData): { files: File[] } | { error: string } {
  const files = f.getAll("file").filter((x): x is File => x instanceof File && x.size > 0);
  if (!files.length) return { error: "Choose at least one file from last year." };
  if (files.length > FILES_ALL) return { error: `Choose at most ${FILES_ALL} files.` };
  for (const x of files) {
    if (!ENDINGS[ending(x.name)]) return { error: `${x.name}: choose a PDF, a Word or Excel file, or a text file (a WhatsApp chat export is .txt).` };
    if (x.size > FILES_MOST) return { error: `${x.name} is over 4 MB. Save a smaller copy.` };
  }
  if (files.reduce((n, x) => n + x.size, 0) > FILES_MOST) return { error: "The files together are over 4 MB. Draft from fewer, or smaller, files." };
  return { files };
}

/** form: event (the event's name), file (one or more of last year's files). The engine reads the files and the model drafts; nothing is
 *  written. Refusals come back as words (drafting not switched on, no credit, a draft the checks refused). */
export async function draftPlaybook(f: FormData): Promise<Drafted> {
  await requireStaff();
  await mustHold("work");
  await mustHold("playbooks");
  const event = String(f.get("event") ?? "").trim();
  if (!event) return { ok: false, said: "Say which event this playbook is for." };
  const got = filesOf(f);
  if ("error" in got) return { ok: false, said: got.error };
  const files = await Promise.all(got.files.map(async (x) => ({ name: x.name.slice(-200), b64: Buffer.from(await x.arrayBuffer()).toString("base64") })));
  try {
    const r = await engineSendWithin("/work/playbooks/draft", { event, files }, 120_000);
    const body = (await r.json().catch(() => null)) as (Partial<Draft> & { detail?: unknown }) | null;
    if (!r.ok || !body?.steps) {
      return { ok: false, said: typeof body?.detail === "string" ? body.detail : "The AI could not answer just now. Write the playbook yourself, or try again later." };
    }
    return { ok: true, name: body.name ?? event, purpose: body.purpose ?? "", steps: body.steps, unclear: body.unclear ?? [] };
  } catch {
    return { ok: false, said: "The engine did not answer. Write the playbook yourself, or try again in a minute." };
  }
}

const text = (v: unknown, most: number) => String(v ?? "").trim().slice(0, most);
const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, 40) : []);

/** form: name, purpose, steps (JSON: the edited steps, each with `files`, the positions of the files it should link), file (the files,
 *  when `keep` is on), keep. One transaction: the files in Documents (category "Events"), the playbook, then each step. */
export async function saveDraft(f: FormData): Promise<SavedDraft> {
  await requireStaff();
  await mustHold("work");
  await mustHold("playbooks");
  const keep = f.get("keep") === "on";
  if (keep && !(await requireRight("documents"))) return { ok: false, said: "Keeping files in Documents needs the right to keep documents. Untick it, or ask someone who has it." };
  let steps: (DraftStep & { files?: unknown })[];
  try {
    steps = JSON.parse(String(f.get("steps") ?? "[]"));
    if (!Array.isArray(steps)) throw new Error();
  } catch {
    return { ok: false, said: "The steps could not be read. Draft again." };
  }
  if (!steps.length) return { ok: false, said: "A playbook needs at least one step." };
  if (steps.length > 40) return { ok: false, said: "A draft has at most 40 steps." };
  const name = text(f.get("name"), 120);
  const kept = keep ? filesOf(f) : { files: [] as File[] };
  if ("error" in kept) return { ok: false, said: kept.error };
  try {
    const id = await together(async (tx) => {
      const docs: string[] = [];
      for (const x of kept.files) {
        const title = x.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 200) || "Last year's file";
        const body = Buffer.from(await x.arrayBuffer());
        const [d] = await tx<{ id: string }[]>`
          select public.document_add(${title}, ${"Events"}, ${null}, ${null}, ${[]}::text[], ${x.name.slice(-200)}, ${ENDINGS[ending(x.name)]}, ${body}) as id`;
        docs.push(d.id);
      }
      const [pb] = await tx<{ id: string }[]>`
        select public.playbook_save(${null}::uuid, ${name}, ${"event"}, ${text(f.get("purpose"), 1000)}, ${null}::uuid) as id`;
      let ord = 0;
      for (const s of steps) {
        const linked = [...new Set(list(s.files).map(Number))].filter((i) => Number.isInteger(i) && docs[i]).map((i) => ({ document_id: docs[i], need: "reference" }));
        const days = Number.isInteger(s.days_before) ? s.days_before : Number.parseInt(String(s.days_before), 10);
        await tx`
          select public.playbook_step_save(${null}::uuid, ${pb.id}::uuid, ${ord++}::int, ${text(s.title, 200)}, ${text(s.role_code, 60) || null},
            ${Number.isFinite(days) ? days : 0}::int, ${text(s.instructions, 2000)}, ${list(s.dos)}::text[], ${list(s.donts)}::text[], ${tx.json(linked)}::jsonb)`;
      }
      return pb.id;
    });
    revalidatePath("/work/playbooks");
    if (keep) revalidatePath("/setup/documents");
    return { ok: true, said: `"${name}" is saved with ${steps.length} step${steps.length === 1 ? "" : "s"}.`, id };
  } catch (e) {
    return { ok: false, said: `${refusal(e)} Nothing was saved.` };
  }
}
