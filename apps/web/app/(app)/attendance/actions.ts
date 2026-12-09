"use server";

// Save register (SO-register, ADR 0166; the Today tab of Attendance, ADR 0190): the one door that writes marks, `register_save`, in the signed-in person's name.
// An educator saves only a class they teach today, and only today; the office any class and any past day (never a day
// ahead: the database refuses that too). Ends in `redirect` back to the page with `done=saved` or `refused=` in the address.

import { mustHold } from "@/lib/rights";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { myDesk } from "@/lib/desk";
import { namesMayShow } from "@/lib/queries-coordinator";
import { realDate } from "./data";
import { schoolToday } from "@/lib/school-clock";

const HERE = "/attendance";
const MARKS = ["here", "away", "late"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** form: class, on (YYYY-MM-DD), and one `mark-<child id>` of here, away or late for each child. */
export async function saveRegister(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("register");
  const [desk, office, today] = await Promise.all([myDesk(), namesMayShow(), schoolToday()]);
  const cls = String(form.get("class") ?? "");
  const on = String(form.get("on") ?? "");
  if (!UUID.test(cls) || !realDate(on)) redirect(HERE);
  const back = (what: string): never => redirect(`${HERE}?class=${cls}${office && on !== today ? `&on=${on}` : ""}&${what}`);
  if (!office && !desk.classes.some((c) => c.id === cls)) return back("refused=class");
  if (on > today) return back("refused=ahead");
  if (on < today && !office) return back("refused=past");
  const marks = [...form.entries()].flatMap(([k, v]) => (k.startsWith("mark-") && UUID.test(k.slice(5)) && MARKS.includes(String(v)) ? [{ child_id: k.slice(5), mark: String(v) }] : []));
  if (!marks.length) return back("refused=none");
  try {
    await sql`select register_save(${cls}::uuid, ${on}::date, ${sql.json(marks)}::jsonb, ${me.email}, ${office})`;
  } catch {
    return back("refused=db");
  }
  const n = (m: string) => marks.filter((x) => x.mark === m).length;
  return back(`done=saved&n=${marks.length}&here=${n("here")}&away=${n("away")}&late=${n("late")}`);
}
