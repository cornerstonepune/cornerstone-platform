"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { namesMayShow } from "@/lib/queries-coordinator";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The office marks an exception dealt with, and says why: the line stays, with who and the note. Checked here, on the server, first. */
export async function markDealtWith(form: FormData): Promise<void> {
  const me = await requireStaff();
  const q = String(form.get("q") ?? "").trim();
  const back = (extra = "") => {
    const u = new URLSearchParams(q ? { q } : {});
    if (extra) u.set("refused", extra);
    return u.size ? `/setup/families?${u}` : "/setup/families";
  };
  if (!(await namesMayShow())) redirect("/setup/families?refused=office");
  const id = String(form.get("id") ?? "");
  if (!UUID.test(id)) redirect(back("line"));
  const note = String(form.get("note") ?? "").trim();
  if (!note) redirect(back("note"));
  await sql`
    update pii.family_exception set resolved_at = now(), resolved_by = ${me.email}, resolved_note = ${note}, updated_at = now()
    where id = ${id}::uuid and resolved_at is null`;
  revalidatePath("/setup/families");
  redirect(back());
}
