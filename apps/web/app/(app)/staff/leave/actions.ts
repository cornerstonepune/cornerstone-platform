"use server";

// The four things a person does on /staff/leave (SO-leave, ADR 0167), each only through its database function: ask for
// leave, withdraw it, decide it (approve or decline), name a cover. Each checks who is asking here, on the server, first
// (`requireStaff()`); the database refuses a person who may not decide, or decides their own, or names a cover on leave.
// A refusal comes back as `?refused=<code>`, a success as `?done=<what>`, read by page.tsx. Never a name in the address.

import { mustHold } from "@/lib/rights";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { school } from "@/lib/queries-coordinator";
import { KINDS, mayDecide, PARTS, realDay } from "./data";

const HERE = "/staff/leave";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const REFUSALS: [RegExp, string][] = [
  [/already in another request/, "overlap"],
  [/already (waiting|approved|declined|withdrawn)/, "decided"],
  [/never by the person asking/, "own"],
  [/only the person who asked/, "withdraw"],
  [/names a cover/, "nocover"],
  [/active member of this school/, "notstaff"],
  [/only a coordinator/, "only"],
  [/says why/, "reason"],
  [/on leave that day/, "onleave"],
  [/today or a day ahead/, "past"],
];

/** Run the database call; a refusal of the database (a raised sentence) is the page's `refused=` code (`other` when unmapped); a fault is thrown. */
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
const go = (to: string, said: Record<string, string>): never => redirect(`${to}${to.includes("?") ? "&" : "?"}${new URLSearchParams(said)}`);

/** form: from, to (days), part, kind, note. Always for the signed-in person: leave_ask(me.id, …). */
export async function askLeave(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("leave");
  const [from, to, part, kind] = [text(form, "from"), text(form, "to"), text(form, "part"), text(form, "kind")];
  if (!me.id || !(PARTS as readonly string[]).includes(part) || !(KINDS as readonly string[]).includes(kind)) redirect(HERE);
  if (!realDay(from) || !realDay(to)) go(HERE, { refused: "date" });
  if (to < from) go(HERE, { refused: "order" });
  if (part !== "whole" && to !== from) go(HERE, { refused: "half" });
  const refused = await attempt(() => sql`select leave_ask(${me.id!}::uuid, ${from}::date, ${to}::date, ${part}, ${kind}, ${text(form, "note").slice(0, 500)})`);
  go(HERE, refused ? { refused } : { done: "asked" });
}

/** form: id. leave_decide(id, 'withdrawn', …) by the person who asked. */
export async function withdrawLeave(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("leave");
  const id = text(form, "id");
  if (!me.id || !UUID.test(id)) redirect(HERE);
  const refused = await attempt(() => sql`select leave_decide(${id}::uuid, 'withdrawn', null, ${me.id!}::uuid, ${me.email})`);
  go(HERE, refused ? { refused } : { done: "withdrawn" });
}

/** form: id, reason, and the pressed button's `as`: "approved" or "declined". The database says who may. */
export async function decideLeave(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("leave");
  const id = text(form, "id");
  const as = text(form, "as");
  if (!me.id || !UUID.test(id) || (as !== "approved" && as !== "declined")) redirect(HERE);
  const reason = text(form, "reason").slice(0, 500);
  const open = `${HERE}?r=${id}`;
  if (as === "declined" && !reason) go(open, { refused: "reason" });
  const refused = await attempt(() => sql`select leave_decide(${id}::uuid, ${as}, ${reason || null}, ${me.id!}::uuid, ${me.email})`);
  if (refused) go(open, { refused });
  go(HERE, { done: as === "approved" ? "approved" : "declined" });
}

/** form: class, on (a day), staff. cover_name(class, on, staff, me.id, me.email): the database also checks who asks. */
export async function nameCover(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("leave");
  const [cls, on, who] = [text(form, "class"), text(form, "on"), text(form, "staff")];
  if (!UUID.test(cls) || !UUID.test(who)) redirect(HERE);
  if (!realDay(on)) go(HERE, { refused: "date" });
  const there = `${HERE}?on=${on}`;
  if (!me.id || !(await mayDecide(me.id))) go(there, { refused: "nocover" });
  const [mine] = await sql`select 1 from school_class where id = ${cls}::uuid and tenant_id = ${school()}`;
  if (!mine) redirect(HERE);
  const refused = await attempt(() => sql`select cover_name(${cls}::uuid, ${on}::date, ${who}::uuid, ${me.id!}::uuid, ${me.email})`);
  go(there, refused ? { refused, s: who } : { done: "cover", s: who, c: cls });
}
