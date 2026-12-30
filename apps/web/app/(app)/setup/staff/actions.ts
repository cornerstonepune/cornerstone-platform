"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { writeGrant, type Said } from "@/lib/grants";
import { addStaff } from "@/lib/staff-add";
import { mustHold } from "@/lib/rights";
import { sql } from "@/lib/db";
import { parseSheet, planSheet, type Planned } from "@/lib/work-reach";

const HERE_PATH = "/setup/staff";

/** The coordinator adds a member of staff on Staff and classes (the one rule is `lib/staff-add.ts`, shared with the old Staff page). Checked
 *  here, on the server, first: hiding the button is not the check. The person is put on the list with no password and emailed a link to
 *  set their own; the address carries no name. */
export async function addPersonHere(formData: FormData): Promise<void> {
  await mustHold("families");
  await requireStaff();
  if (!(await namesMayShow())) redirect("/setup/staff?denied=1");
  const done = await addStaff(formData);
  if (!done.added) redirect(`/setup/staff?refused=${done.why}`);
  revalidatePath("/", "layout");
  redirect(`/setup/staff?added=${done.mailed ? "1" : "nomail"}`);
}

const NOT_YOURS = "Only the coordinators can change who holds a class.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** The coordinator gives a person a class role on Staff and classes, from today (`POST /staff/grants/give`). The engine owns the rules and
 *  answers in the grant table's own words: they come back as the form's message, never in the address. Checked here first: hiding the
 *  button is not the check. */
export async function giveGrant(_before: Said, form: FormData): Promise<Said> {
  await mustHold("families");
  const me = await requireStaff();
  if (!(await namesMayShow())) return { ok: false, said: NOT_YOURS };
  const staff = text(form, "staff_id");
  if (!UUID.test(staff)) return { ok: false, said: "Choose a person from the list." };
  const subject = text(form, "subject");
  const reason = text(form, "reason");
  const said = await writeGrant(
    "/staff/grants/give",
    { actor: me.email, staff_id: staff, role: text(form, "role"), class_label: text(form, "class"), subject: subject || null, reason: reason || null },
    "Given from today.",
  );
  if (said?.ok) revalidatePath("/", "layout");
  return said;
}

/** The coordinator ends a grant today (`POST /staff/grants/end`): the row stays, with its dates; nothing is deleted. */
export async function endGrant(_before: Said, form: FormData): Promise<Said> {
  await mustHold("families");
  const me = await requireStaff();
  if (!(await namesMayShow())) return { ok: false, said: NOT_YOURS };
  const grant = text(form, "grant_id");
  if (!UUID.test(grant)) return { ok: false, said: "That class or role is not on the list." };
  const said = await writeGrant("/staff/grants/end", { actor: me.email, grant_id: grant }, "Ended today. It stays on the list, with its dates.");
  if (said?.ok) revalidatePath("/", "layout");
  return said;
}

/** A member of staff's WhatsApp number, where the morning note and urgent nudges go (ADR 0260). The database keeps one shape (+91 and ten
 *  digits) and refuses anything else in its own words; an empty box clears it. */
export async function savePhone(_before: Said, form: FormData): Promise<Said> {
  await mustHold("families");
  await requireStaff();
  const staff = text(form, "staff_id");
  if (!UUID.test(staff)) return { ok: false, said: "Choose a person from the list." };
  try {
    const [r] = await sql<{ p: string | null }[]>`select public.staff_phone_set(${staff}::uuid, ${text(form, "phone")}) as p`;
    revalidatePath(HERE_PATH);
    return { ok: true, said: r?.p ? `Saved: ${r.p}. They are asked to confirm it on their first WhatsApp.` : "Number removed." };
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    return { ok: false, said: m ? m.charAt(0).toUpperCase() + m.slice(1) + "." : "That could not be saved." };
  }
}

/** Load WhatsApp numbers from a sheet (ADR 0262), step one: two columns pasted from a spreadsheet, each line matched to a member of staff. Nothing is saved. */
export async function planNumbers(text: string): Promise<{ ok: boolean; said: string; lines: Planned[] }> {
  await mustHold("families");
  await requireStaff();
  const lines = parseSheet(text);
  if (!lines.length) return { ok: false, said: "Paste two columns: a name, then a number.", lines: [] };
  try {
    return { ok: true, said: "", lines: await planSheet(lines) };
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    return { ok: false, said: m ? `${m}.` : "The sheet could not be read.", lines: [] };
  }
}

/** Step two: the same text is matched again here (nothing from the browser is trusted), then the clean lines are saved one by one through
 *  `staff_phone_set`: lines with a new number, and a change only for each person in `replace`. Refused lines are left alone. */
export async function saveNumbers(text: string, replace: string[]): Promise<Said & { saved: number }> {
  await mustHold("families");
  await requireStaff();
  const plan = await planNumbers(text);
  if (!plan.ok) return { ok: false, said: plan.said, saved: 0 };
  const yes = new Set(replace.filter((x) => UUID.test(x)));
  let saved = 0;
  for (const l of plan.lines) {
    if (!l.staff_id || !l.phone) continue;
    if (l.status === "new" || (l.status === "change" && yes.has(l.staff_id))) {
      await sql`select public.staff_phone_set(${l.staff_id}::uuid, ${l.phone})`;
      saved++;
    }
  }
  revalidatePath(HERE_PATH);
  return { ok: true, said: saved ? `Saved ${saved} ${saved === 1 ? "number" : "numbers"}. They are asked to confirm on their first WhatsApp.` : "Nothing to save.", saved };
}
