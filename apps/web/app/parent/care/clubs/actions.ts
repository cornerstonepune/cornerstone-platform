"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { requireParent } from "@/lib/parent-session";

/** A real calendar day as "YYYY-MM-DD" (not "infinity", not "2027-02-30"). */
function isDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** The refusal code a database error means (`?refused=`), or null when it is not one: rethrow it. The window's refusal is
 *  named by its hint and carries the close date in `detail`; the database's own words never travel in the address. */
function refusalOf(e: unknown): { code: string; on?: string } | null {
  if (typeof e !== "object" || e === null) return null;
  const { code, hint, detail, message } = e as { code?: string; hint?: string; detail?: string; message?: string };
  if (hint === "club_window_closed") return { code: "closed", on: detail };
  if (code === "42501" || code === "22P02" || code === "23514" || code === "23505") return { code: "failed" };
  if (code === "P0001") {
    const words = message ?? "";
    return { code: words.includes("from age") ? "age" : words.includes("is full") ? "full" : "failed" };
  }
  return null;
}

/** Joins or stops one club for one of the signed-in parent's children through `pii.parent_club`; back to
 *  `/parent/care/clubs`, with `?refused=<code>` when the database refuses. */
export async function setClub(form: FormData): Promise<void> {
  const me = await requireParent();
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const child = text("child");
  const club = text("club");
  const month = text("month");
  const join = text("join");
  if (!child || !club || !isDay(month) || !month.endsWith("-01") || (join !== "true" && join !== "false")) redirect("/parent/care/clubs?refused=failed");

  let back = "/parent/care/clubs";
  try {
    await sql`select pii.parent_club(${me.id}, ${child}, ${club}, ${month}::date, ${join === "true"})`;
  } catch (e) {
    const r = refusalOf(e);
    if (!r) throw e;
    back += `?refused=${r.code}` + (r.code === "closed" ? `&month=${month}&on=${r.on ?? ""}` : "");
  }
  if (back === "/parent/care/clubs") revalidatePath(back);
  redirect(back);
}
