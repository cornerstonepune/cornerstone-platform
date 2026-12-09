"use server";

// The three things a person does on /notices (ADR 0193): count the families a notice would reach, publish it, withdraw it. Each holds the
// right `notices` here (`mustHold`) and again in the database door (`notice_families`, `notice_publish`, `notice_withdraw`). A refusal
// comes back as `?refused=<code>`, a success as `?done=<what>`.
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { mustHold } from "@/lib/rights";

const HERE = "/notices";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const REFUSALS: [RegExp, string][] = [
  [/title of up to 80/, "title"],
  [/words of up to 600/, "words"],
  [/grades the school has/, "grades"],
  [/last day it shows|cannot be before today/, "date"],
  [/already withdrawn/, "gone"],
  [/may write notices/, "right"],
];

async function attempt(call: () => PromiseLike<unknown>): Promise<string | null> {
  try {
    await call();
    return null;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code !== "P0001") throw e;
    return REFUSALS.find(([re]) => re.test(err.message ?? ""))?.[1] ?? "other";
  }
}
const go = (said: Record<string, string>): never => redirect(`${HERE}?${new URLSearchParams(said)}`);

/** How many families a notice for these grades (none = the whole school) would reach: the confirm step's number. */
export async function familiesFor(grades: string[]): Promise<number> {
  await requireStaff();
  await mustHold("notices");
  const [row] = await sql<{ n: number }[]>`select notice_families(${grades.slice(0, 40)}::text[]) as n`;
  return row?.n ?? 0;
}

/** form: title, words, on (a day, optional), grade (none or several). */
export async function publishNotice(form: FormData): Promise<void> {
  await requireStaff();
  await mustHold("notices");
  const on = String(form.get("on") ?? "");
  const grades = form.getAll("grade").map(String).slice(0, 40);
  const refused = await attempt(
    () => sql`select notice_publish(${String(form.get("title") ?? "")}, ${String(form.get("words") ?? "")}, ${DAY.test(on) ? on : null}::date, null::date, ${grades}::text[])`,
  );
  go(refused ? { refused } : { done: "published" });
}

/** form: id. */
export async function withdrawNotice(form: FormData): Promise<void> {
  await requireStaff();
  await mustHold("notices");
  const id = String(form.get("id") ?? "");
  if (!UUID.test(id)) redirect(HERE);
  const refused = await attempt(() => sql`select notice_withdraw(${id}::uuid)`);
  go(refused ? { refused } : { done: "withdrawn" });
}
