"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { requireRight } from "@/lib/rights";

export type Saved = { ok: boolean; said: string } | null;

const CODE = /^[a-z0-9_]+$/;
/** The database's own sentence (it raises in plain words), capitalised. */
const words = (e: unknown) => {
  const m = e instanceof Error ? e.message.replace(/^[a-z_]+:\s*/, "") : "";
  return m ? m.charAt(0).toUpperCase() + m.slice(1) : "That could not be saved.";
};
const NOT_YOURS = "Only someone who may change roles and access can do this.";

/** Saves a role's name, rights and reach through `role_save`, the one door (it checks the right, the vocabulary, a reason for a sensitive right and
 *  that someone can still change roles). Checked here first: hiding the button is not the check. */
export async function saveRole(input: { role: string; label: string; rights: string[]; reach: Record<string, string>; reason: string }): Promise<Saved> {
  await requireStaff();
  if (!(await requireRight("roles"))) return { ok: false, said: NOT_YOURS };
  if (!CODE.test(input.role)) return { ok: false, said: "That role is not on the list." };
  try {
    await sql`select public.role_save(${input.role}, ${input.label}, ${input.rights}::text[], ${sql.json(input.reach as never)}, ${input.reason.trim() || null})`;
  } catch (e) {
    return { ok: false, said: words(e) };
  }
  revalidatePath("/", "layout");
  return { ok: true, said: "Saved. Everyone who holds this role sees the change now." };
}

/** A new school-wide role, copied from another (`role_add`); the page opens on it. */
export async function addRole(_before: Saved, form: FormData): Promise<Saved> {
  await requireStaff();
  if (!(await requireRight("roles"))) return { ok: false, said: NOT_YOURS };
  const copy = String(form.get("copy") ?? "");
  if (!CODE.test(copy)) return { ok: false, said: "Choose the role to copy." };
  let code: string;
  try {
    const [row] = await sql<{ code: string }[]>`select public.role_add(${String(form.get("label") ?? "")}, ${copy}, ${String(form.get("reason") ?? "").trim() || null}) as code`;
    code = row.code;
  } catch (e) {
    return { ok: false, said: words(e) };
  }
  revalidatePath("/", "layout");
  redirect(`/setup/roles?role=${code}`);
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Gives a person a school-wide role (`role_give`: a sensitive right asks why, a class role is given on Staff and classes). */
export async function giveRole(input: { staff: string; role: string; reason: string }): Promise<Saved> {
  await requireStaff();
  if (!(await requireRight("roles"))) return { ok: false, said: NOT_YOURS };
  if (!ID.test(input.staff) || !CODE.test(input.role)) return { ok: false, said: "Choose the person and the role." };
  try {
    await sql`select public.role_give(${input.staff}::uuid, ${input.role}, ${input.reason.trim() || null})`;
  } catch (e) {
    return { ok: false, said: words(e) };
  }
  revalidatePath("/", "layout");
  return { ok: true, said: "Given. The menu changes the next time they open a page." };
}

/** Ends a school-wide role a person holds by a grant (`role_end`: never their main role, never the last person who can change roles). */
export async function endRole(input: { staff: string; role: string; reason: string }): Promise<Saved> {
  await requireStaff();
  if (!(await requireRight("roles"))) return { ok: false, said: NOT_YOURS };
  if (!ID.test(input.staff) || !CODE.test(input.role)) return { ok: false, said: "Choose the person and the role." };
  try {
    await sql`select public.role_end(${input.staff}::uuid, ${input.role}, ${input.reason.trim() || null})`;
  } catch (e) {
    return { ok: false, said: words(e) };
  }
  revalidatePath("/", "layout");
  return { ok: true, said: "Ended." };
}
