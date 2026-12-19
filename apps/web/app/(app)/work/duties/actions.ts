"use server";

// Work › Duties' changes (ADR 0263): add or change a duty, end one. Each checks here, first, that the person has Work (while the pilot is
// open) and runs events; the database checks again in each door.
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { mustHold } from "@/lib/rights";
import { refusal } from "@/lib/work";

export type Said = { ok: boolean; said: string };

const UUID = /^[0-9a-f-]{36}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** A new duty (no `duty` field) or a duty's words, days, time and person. */
export async function saveDuty(_was: Said | null, f: FormData): Promise<Said> {
  await requireStaff();
  await mustHold("work");
  await mustHold("events");
  const id = text(f, "duty");
  const days = f.getAll("day").map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7);
  const starts = text(f, "starts");
  const ends = text(f, "ends");
  const from = text(f, "from");
  if (id && !UUID.test(id)) return { ok: false, said: "That duty was not found." };
  if (!UUID.test(text(f, "who"))) return { ok: false, said: "Choose who has the duty." };
  if (!TIME.test(starts) || (ends && !TIME.test(ends))) return { ok: false, said: "Say when it starts and ends." };
  if (from && !DAY.test(from)) return { ok: false, said: "That is not a date." };
  try {
    await sql`select public.duty_save(${id || null}::uuid, ${text(f, "title")}, ${text(f, "place") || null}, ${days}::integer[], ${starts}::time, ${ends || null}::time, ${text(f, "who")}::uuid, ${from || null}::date)`;
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
  revalidatePath("/work/duties");
  revalidatePath("/my-day");
  return { ok: true, said: id ? "Saved." : "Added." };
}

/** A duty ends today (the last day it runs). */
export async function endDuty(f: FormData): Promise<void> {
  await requireStaff();
  await mustHold("work");
  await mustHold("events");
  const id = text(f, "duty");
  if (!UUID.test(id)) return;
  try {
    await sql`select public.duty_end(${id}::uuid, null::date)`;
  } catch {
    return; // already ended, or not found: the list below says what is there now
  }
  revalidatePath("/work/duties");
  revalidatePath("/my-day");
}
