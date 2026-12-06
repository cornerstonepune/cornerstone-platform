"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { namesMayShow } from "@/lib/queries-coordinator";

const HERE = "/setup/families";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The office marks an exception dealt with, and says how in a note: without the note nothing is written. Checked here, on the server:
 *  hiding the button is not the check. The row stays, with who and when; nothing is deleted. */
export async function markDealtWith(form: FormData): Promise<void> {
  const me = await requireStaff();
  const q = String(form.get("q") ?? "").trim();
  const back = (extra: Record<string, string> = {}) => {
    const u = new URLSearchParams({ ...extra, ...(q ? { q } : {}) });
    return u.size ? `${HERE}?${u}` : HERE;
  };
  if (!(await namesMayShow())) redirect(`${HERE}?refused=office`);
  const id = String(form.get("id") ?? "");
  if (!UUID.test(id)) redirect(back({ refused: "line" }));
  const note = String(form.get("note") ?? "").trim();
  if (!note) redirect(back({ refused: "note" }));
  await sql`
    update pii.family_exception set resolved_at = now(), resolved_by = ${me.email}, resolved_note = ${note}, updated_at = now()
    where id = ${id} and resolved_at is null`;
  revalidatePath(HERE);
  redirect(back());
}
