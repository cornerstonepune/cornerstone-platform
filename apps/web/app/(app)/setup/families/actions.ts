"use server";

import { mustHold } from "@/lib/rights";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { namesMayShow, school } from "@/lib/queries-coordinator";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The office marks an exception dealt with, with a note saying how. Checked here, on the server, first: hiding the button is not the check. */
export async function markDealtWith(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("families");
  if (!(await namesMayShow())) redirect("/setup/families");
  const id = String(form.get("id") ?? "");
  const q = String(form.get("q") ?? "").trim();
  const back = q ? `/setup/families?q=${encodeURIComponent(q)}` : "/setup/families";
  if (!UUID.test(id)) redirect(back);
  const note = String(form.get("note") ?? "").trim();
  if (!note) redirect(`${back}${q ? "&" : "?"}refused=note`);
  await sql`
    update pii.family_exception set resolved_at = now(), resolved_by = ${me.email}, resolved_note = ${note}, updated_at = now()
    where id = ${id} and tenant_id = ${school()} and resolved_at is null`;
  revalidatePath("/setup/families");
  redirect(back);
}
