"use server";

// A child's observations (ADR 0240): add a note, put one right, withdraw one, close a red note's follow-up. Each checks the session here;
// the database's doors check again who may see the child, who minds the class, and the school's areas, so a hidden button is never the
// only check.
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { mustHold } from "@/lib/rights";
import { sql } from "@/lib/db";

export type Said = { ok: boolean; said: string };

const UUID = /^[0-9a-f-]{36}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const words = (e: unknown) => {
  const m = e instanceof Error ? e.message.replace(/^[a-z_]+:\s*/, "") : "";
  return m ? m.charAt(0).toUpperCase() + m.slice(1) + "." : "That could not be saved.";
};
const fields = (f: FormData) => ({ area: text(f, "area"), theme: text(f, "theme") || null, signal: text(f, "signal"), words: text(f, "words") });

export async function addObservation(f: FormData): Promise<Said> {
  await mustHold("children");
  await requireStaff();
  const child = text(f, "child");
  const on = text(f, "on");
  if (!UUID.test(child) || !DAY.test(on)) return { ok: false, said: "That could not be saved." };
  const a = fields(f);
  try {
    await sql`select public.observation_add(${child}, ${a.area}, ${a.theme}, ${a.signal}, ${a.words}, ${on}::date, 'typed', null)`;
  } catch (e) {
    return { ok: false, said: words(e) };
  }
  revalidatePath(`/growth/${child}`);
  return { ok: true, said: a.signal === "red" ? "Saved. The coordinator sees it as a follow-up." : "Saved." };
}

export async function correctObservation(f: FormData): Promise<Said> {
  await mustHold("children");
  await requireStaff();
  const id = text(f, "id");
  const child = text(f, "child");
  if (!UUID.test(id) || !UUID.test(child)) return { ok: false, said: "That could not be saved." };
  const a = fields(f);
  try {
    await sql`select public.observation_correct(${id}, ${a.area}, ${a.theme}, ${a.signal}, ${a.words}, ${text(f, "reason")})`;
  } catch (e) {
    return { ok: false, said: words(e) };
  }
  revalidatePath(`/growth/${child}`);
  return { ok: true, said: "Corrected. The old note is kept behind it." };
}

export async function withdrawObservation(f: FormData): Promise<Said> {
  await mustHold("children");
  await requireStaff();
  const id = text(f, "id");
  const child = text(f, "child");
  if (!UUID.test(id) || !UUID.test(child)) return { ok: false, said: "That could not be withdrawn." };
  try {
    await sql`select public.observation_withdraw(${id}, ${text(f, "reason")})`;
  } catch (e) {
    return { ok: false, said: words(e) };
  }
  revalidatePath(`/growth/${child}`);
  return { ok: true, said: "Withdrawn. It no longer counts or shows." };
}

export async function closeFollowUp(f: FormData): Promise<Said> {
  await mustHold("children");
  await requireStaff();
  const id = text(f, "id");
  const child = text(f, "child");
  if (!UUID.test(id) || !UUID.test(child)) return { ok: false, said: "That could not be closed." };
  try {
    await sql`select public.observation_close(${id}, ${text(f, "note")})`;
  } catch (e) {
    return { ok: false, said: words(e) };
  }
  revalidatePath(`/growth/${child}`);
  return { ok: true, said: "Follow-up closed." };
}
