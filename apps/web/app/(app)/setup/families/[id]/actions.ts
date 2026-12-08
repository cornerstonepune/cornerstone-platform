"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { EngineDown, engineSend } from "@/lib/engine";
import type { Said } from "@/lib/grants";
import { namesMayShow, school } from "@/lib/queries-coordinator";
import { nextYear } from "../data";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
// The engine answers a refusal with a text, or a list of {msg} when the request itself was malformed.
const detailText = (body: { detail?: unknown } | null) => {
  const d = body?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d) && typeof d[0]?.msg === "string") return d[0].msg as string;
  return "That could not be saved.";
};
const no = (said: string): Said => ({ ok: false, said });

/** The office corrects a child's programme for next year, with the reason. Checked here, on the server, first: hiding the button is not the check.
 *  The correction is the office's, and the child's open line on the exceptions list is dealt with by it. */
export async function correctNextYear(_before: Said, form: FormData): Promise<Said> {
  const me = await requireStaff();
  if (!(await namesMayShow())) return no("Only the office can correct a programme.");
  const child = text(form, "child");
  const grade = text(form, "grade");
  const campus = text(form, "campus");
  const why = text(form, "why");
  const daycare = form.get("daycare") === "on";
  if (!why) return no("Say the reason: the office's correction always has one.");
  if (!UUID.test(child) || !UUID.test(campus)) return no("This child has no programme for next year yet.");
  const [offered] = await sql<{ grade: string; campus: string; ok: boolean; daycareOk: boolean }[]>`
    select (select name from grade where tenant_id = ${school()} and code = ${grade}) as grade, (select name from campus where tenant_id = ${school()} and id = ${campus}) as campus,
           exists (select 1 from programme_word where tenant_id = ${school()} and grade_code = ${grade} and campus_id = ${campus}) as ok,
           exists (select 1 from programme_word where tenant_id = ${school()} and daycare) as "daycareOk"`;
  if (!offered.ok) return no(`${offered.grade ?? grade} is not offered at ${offered.campus ?? "that campus"}.`);
  if (daycare && !offered.daycareOk) return no("Daycare is not offered.");
  const next = await nextYear();
  if (!next) return no("This child has no programme for next year yet.");
  // The engine moves the programme and reprices the year's fee in one transaction (ADR 0178).
  let res: Response;
  try {
    res = await engineSend("/fees/reprice", { actor: me.email, child_id: child, year_label: next.label, grade_code: grade, campus_id: campus, daycare, why });
  } catch (e) {
    if (e instanceof EngineDown) return no(e.message);
    throw e;
  }
  if (res.status === 404) return no("This child has no programme for next year yet.");
  if (!res.ok) return no(res.status < 500 ? detailText(await res.json().catch(() => null)) : "That could not be saved. Nothing was changed.");
  const priced = (await res.json()) as { repriced: boolean; before: string; after: string };
  await sql`
    update pii.family_exception set resolved_at = now(), resolved_by = ${me.email}, resolved_note = ${why}, updated_at = now()
    where tenant_id = ${school()} and child_id = ${child} and resolved_at is null
      and reason in ('daycare_only', 'top_grade', 'unknown_programme', 'two_grades', 'no_campus')`;
  revalidatePath("/setup/families", "layout");
  return { ok: true, said: priced.repriced ? `Saved. ${next.label} fee repriced: ${priced.before} → ${priced.after}.` : "Saved as the office's." };
}
