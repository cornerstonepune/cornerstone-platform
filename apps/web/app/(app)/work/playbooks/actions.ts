"use server";

// Work › Playbooks' changes (ADR 0260): make or change a playbook, add or change a step, take a step or the playbook away. Each checks
// here, first, that the person has Work (while the pilot is open) and keeps playbooks; the database checks again in each door.
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { refusal } from "@/lib/work";
import { mustHold } from "@/lib/rights";

export type Said = { ok: boolean; said: string; id?: string };

const UUID = /^[0-9a-f-]{36}$/;
const NEEDS = ["must_send", "reference", "fill_in"];
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const lines = (f: FormData, k: string) => text(f, k).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const uuidOrNull = (v: string) => (UUID.test(v) ? v : null);

/** A new playbook (no `playbook` field) or a playbook's words and keeper. */
export async function savePlaybook(f: FormData): Promise<Said> {
  await requireStaff();
  await mustHold("work");
  await mustHold("playbooks");
  const id = uuidOrNull(text(f, "playbook"));
  const kind = text(f, "kind") === "job" ? "job" : "event";
  try {
    const [r] = await sql<{ id: string }[]>`
      select public.playbook_save(${id}::uuid, ${text(f, "name")}, ${kind}, ${text(f, "purpose")}, ${uuidOrNull(text(f, "keeper"))}::uuid) as id`;
    revalidatePath("/work/playbooks");
    if (id) revalidatePath(`/work/playbooks/${id}`);
    return { ok: true, said: id ? "Saved." : `"${text(f, "name")}" is made. Add its steps.`, id: r.id };
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
}

/** A new step (no `step` field) or a step's words. Documents come as one field each, `doc:<id>` holding the need ("" is not used). */
export async function saveStep(f: FormData): Promise<Said> {
  await requireStaff();
  await mustHold("work");
  await mustHold("playbooks");
  const playbook = uuidOrNull(text(f, "playbook"));
  if (!playbook) return { ok: false, said: "That playbook was not found." };
  const docs = [...f.entries()].flatMap(([k, v]) => {
    const id = k.startsWith("doc:") ? k.slice(4) : "";
    return UUID.test(id) && NEEDS.includes(String(v)) ? [{ document_id: id, need: String(v) }] : [];
  });
  const days = Number.parseInt(text(f, "days"), 10);
  try {
    await sql`
      select public.playbook_step_save(${uuidOrNull(text(f, "step"))}::uuid, ${playbook}::uuid, null::int, ${text(f, "title")}, ${text(f, "role") || null},
        ${Number.isFinite(days) ? days : 0}::int, ${text(f, "instructions")}, ${lines(f, "dos")}::text[], ${lines(f, "donts")}::text[], ${sql.json(docs)}::jsonb)`;
    revalidatePath(`/work/playbooks/${playbook}`);
    revalidatePath("/work/playbooks");
    return { ok: true, said: "Step saved." };
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
}

/** A step taken away (`step` given) or the whole playbook (no `step`); tasks already made keep their copy. */
export async function removePlaybook(f: FormData): Promise<Said> {
  await requireStaff();
  await mustHold("work");
  await mustHold("playbooks");
  const playbook = uuidOrNull(text(f, "playbook"));
  if (!playbook) return { ok: false, said: "That playbook was not found." };
  const step = uuidOrNull(text(f, "step"));
  try {
    await sql`select public.playbook_remove(${playbook}::uuid, ${step}::uuid)`;
    revalidatePath(`/work/playbooks/${playbook}`);
    revalidatePath("/work/playbooks");
    return { ok: true, said: step ? "Step taken away." : "Playbook taken away." };
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
}
