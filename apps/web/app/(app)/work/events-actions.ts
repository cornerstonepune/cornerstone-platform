"use server";

// Work › Events' changes (ADR 0260): make an event (with the preview's tasks), change its name, date, owner or state, add a task to it, and
// change many of its tasks at once. Each checks here, first, the right `work` (the pilot gate) and, for running an event, `events`; the
// database checks again in each door (who runs the event). The website never writes a Work table: every change is one `public.*` door.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { mustHold } from "@/lib/rights";
import { preview, refusal, type PreviewLine } from "@/lib/work";
import { hearRecording } from "@/lib/hear";
import type { Heard } from "@/components/speak-words";

export type Said = { ok: boolean; said: string };
export type Assign = { step_id: string | null; task_id: string | null; owner_id: string | null; title: string; skip: boolean };

const UUID = /^[0-9a-f-]{36}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** The preview of a new event: the tasks a playbook, or last year's event, would give for a date. */
export async function previewEvent(from: { playbook: string | null; event: string | null }, on: string): Promise<{ ok: boolean; said: string; lines: PreviewLine[] }> {
  await requireStaff();
  await mustHold("work");
  await mustHold("events");
  if (!DAY.test(on)) return { ok: false, said: "Choose the event's date first.", lines: [] };
  if ((from.playbook && !UUID.test(from.playbook)) || (from.event && !UUID.test(from.event))) return { ok: false, said: "That start was not found.", lines: [] };
  try {
    return { ok: true, said: "", lines: await preview(from, on) };
  } catch (e) {
    return { ok: false, said: refusal(e, "The tasks could not be worked out."), lines: [] };
  }
}

/** Make the event with the tasks as the person changed them (a skipped one is left out). → the new event's id in `said` when ok. */
export async function makeEvent(f: { name: string; on: string; owner: string; playbook: string | null; event: string | null; assign: Assign[] }): Promise<Said> {
  await requireStaff();
  await mustHold("work");
  await mustHold("events");
  const name = f.name.trim();
  if (!name) return { ok: false, said: "Give the event a name." };
  if (!DAY.test(f.on)) return { ok: false, said: "Give the event a date." };
  if (!UUID.test(f.owner)) return { ok: false, said: "Choose who owns the event." };
  const ids = [f.playbook, f.event, ...f.assign.flatMap((a) => [a.step_id, a.task_id, a.owner_id])].filter((x): x is string => !!x);
  if (ids.some((x) => !UUID.test(x))) return { ok: false, said: "That could not be saved." };
  try {
    const [r] = await sql<{ id: string }[]>`
      select public.event_make(${name}, ${f.on}::date, ${f.owner}::uuid, ${f.playbook}::uuid, ${f.event}::uuid, ${sql.json(f.assign.map((a) => ({ step_id: a.step_id, task_id: a.task_id, owner_id: a.owner_id, title: a.title.slice(0, 200), skip: a.skip })))}::jsonb) as id`;
    revalidatePath("/work");
    return { ok: true, said: r.id };
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
}

/** Back to the event's page with what happened said at the top of it. */
function back(event: string, said: string, ok: boolean, tab = "plan"): never {
  revalidatePath(`/work/events/${event}`);
  revalidatePath("/work");
  redirect(`/work/events/${event}?tab=${tab}&${ok ? "said" : "wrong"}=${encodeURIComponent(said)}`);
}

/** Rename, move the date (every task not done moves with it), change who owns it, or mark it done or cancelled. */
export async function setEvent(f: FormData): Promise<void> {
  await requireStaff();
  await mustHold("work");
  await mustHold("events");
  const id = text(f, "event");
  if (!UUID.test(id)) redirect("/work");
  const name = text(f, "name") || null;
  const on = text(f, "on") || null;
  const owner = text(f, "owner") || null;
  const state = text(f, "state") || null;
  if ((on && !DAY.test(on)) || (owner && !UUID.test(owner)) || (state && !["planning", "done", "cancelled"].includes(state))) back(id, "That could not be saved.", false);
  try {
    await sql`select public.event_set(${id}::uuid, ${name}, ${on}::date, ${owner}::uuid, ${state})`;
  } catch (e) {
    back(id, refusal(e), false);
  }
  back(id, "Saved.", true);
}

/** A task added to the event from its page. */
export async function addEventTask(f: FormData): Promise<void> {
  await requireStaff();
  await mustHold("work");
  await mustHold("events");
  const id = text(f, "event");
  if (!UUID.test(id)) redirect("/work");
  const title = text(f, "title");
  const owner = text(f, "owner") || null;
  const due = text(f, "due") || null;
  if (!title) back(id, "Say what needs doing.", false);
  if ((owner && !UUID.test(owner)) || (due && !DAY.test(due))) back(id, "That could not be saved.", false);
  try {
    await sql`select public.task_add(${title}, ${owner}::uuid, ${due}::date, null, ${id}::uuid, ${f.get("urgent") === "on"}, null)`;
  } catch (e) {
    back(id, refusal(e), false);
  }
  back(id, `Added: ${title}.`, true);
}

/** The ticked tasks changed together: `do` is give (to `owner`), move (by `days`), urgent, or done. Says how many changed. */
export async function bulkTasks(f: FormData): Promise<void> {
  await requireStaff();
  await mustHold("work");
  await mustHold("events");
  const id = text(f, "event");
  if (!UUID.test(id)) redirect("/work");
  const ids = f.getAll("task").map(String).filter((x) => UUID.test(x));
  if (!ids.length) back(id, "Tick the tasks first.", false);
  const how = text(f, "do");
  let set: Record<string, unknown>;
  if (how === "give") {
    const owner = text(f, "owner");
    if (!UUID.test(owner)) back(id, "Choose who to give them to.", false);
    set = { owner_id: owner };
  } else if (how === "move") {
    const days = Number.parseInt(text(f, "days"), 10);
    if (!Number.isFinite(days) || days === 0 || Math.abs(days) > 365) back(id, "Say how many days to move them: 3 later, or -2 earlier.", false);
    set = { shift_days: days };
  } else if (how === "urgent") set = { urgent: true };
  else if (how === "done") set = { done: true };
  else back(id, "That could not be saved.", false);
  let n = 0;
  try {
    const [r] = await sql<{ n: number }[]>`select public.tasks_bulk(${ids}::uuid[], ${sql.json(set as never)}) as n`;
    n = r.n;
  } catch (e) {
    back(id, refusal(e), false);
  }
  const left = ids.length - n;
  back(id, `${n} changed.${how === "done" && left > 0 ? ` ${left} left as they are: each has a document that must be sent, so tick it off on its own page.` : ""}`, true);
}

/** One line of an event's debrief (ADR 0273): what worked, what broke, or what to change next time. Anyone who sees the event adds one. */
export async function addLearning(event: string, kind: string, words: string): Promise<Said> {
  await requireStaff();
  await mustHold("work");
  if (!UUID.test(event)) return { ok: false, said: "That event was not found." };
  if (!["worked", "broke", "change"].includes(kind)) return { ok: false, said: "That could not be saved." };
  if (!words.trim()) return { ok: false, said: "Write it first." };
  try {
    await sql`select public.event_learning_add(${event}::uuid, ${kind}, ${words.trim().slice(0, 1000)})`;
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
  revalidatePath(`/work/events/${event}`);
  return { ok: true, said: "Added. It comes back when this event is planned again." };
}

/** Take one learning away (who wrote it, or who runs the event). */
export async function removeLearning(f: FormData): Promise<void> {
  await requireStaff();
  await mustHold("work");
  const id = text(f, "learning");
  const event = text(f, "event");
  if (!UUID.test(id) || !UUID.test(event)) redirect("/work");
  try {
    await sql`select public.event_learning_remove(${id}::uuid)`;
  } catch (e) {
    back(event, refusal(e), false, "learnings");
  }
  back(event, "Taken away.", true, "learnings");
}

/** The words of what was said into the phone for a learning (nothing of the recording is kept). */
export async function hearLearning(f: FormData): Promise<Heard> {
  await requireStaff();
  await mustHold("work");
  return hearRecording(f);
}
