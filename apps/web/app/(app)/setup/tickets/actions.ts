"use server";

// Setup › Tickets' saves (ADR 0233 item 3): a level's rule, a type's words and level, a new type. Each checks here, first, that the
// person holds the setup right (the tables carry no right check of their own: hiding the button is not the check). A change is written in
// one transaction that names who made it and why (`app.changed_by`, `app.change_reason`), which the database's change_log trigger keeps.
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { sql, together } from "@/lib/db";
import { mustHold } from "@/lib/rights";
import { school } from "@/lib/queries-coordinator";

export type Saved = { ok: boolean; said: string };
const CLOCKS = ["school", "always"];
const CODE = /^[a-z][a-z0-9_]*$/;
const whole = (n: unknown, max: number) => Number.isInteger(n) && (n as number) > 0 && (n as number) <= max;
const words = (e: unknown) => {
  const m = e instanceof Error ? e.message.replace(/^[a-z_]+:\s*/, "") : "";
  return m ? m.charAt(0).toUpperCase() + m.slice(1) : "That could not be saved.";
};

async function roleCodes(): Promise<Set<string>> {
  return new Set((await sql<{ code: string }[]>`select code from role where tenant_id = ${school()}`).map((r) => r.code));
}
/** Runs `write` in one transaction that says who changes it and why, for the change log. */
async function kept(staffId: string, reason: string, write: (tx: Parameters<Parameters<typeof together>[0]>[0]) => Promise<unknown>) {
  await together(async (tx) => {
    await tx`select set_config('app.changed_by', ${`staff:${staffId}`}, true), set_config('app.change_reason', ${reason}, true)`;
    await write(tx);
  });
}

export type LevelInput = { level: number; label: string; reply_minutes: number; clock: string; owner_role: string | null; escalate_roles: string[]; repeat_minutes: number | null; max_reminders: number; auto_close_days: number | null; reason: string };

/** A level's rule: its name, how long a parent may wait and on which clock, who owns it, who is told when late and how often, when it closes itself. */
export async function saveLevel(input: LevelInput): Promise<Saved> {
  const me = await requireStaff();
  await mustHold("setup");
  const roles = await roleCodes();
  if (!Number.isInteger(input.level) || input.level < 1 || input.level > 4) return { ok: false, said: "A level is 1 to 4." };
  if (!input.label.trim()) return { ok: false, said: "Give the level a name." };
  if (!whole(input.reply_minutes, 60 * 24 * 30)) return { ok: false, said: "Reply within: a whole number of minutes, at most 30 days." };
  if (!CLOCKS.includes(input.clock)) return { ok: false, said: "Choose the clock: school hours or always." };
  if (input.owner_role && !roles.has(input.owner_role)) return { ok: false, said: "That role is not one of the school's." };
  if (input.escalate_roles.some((r) => !roles.has(r))) return { ok: false, said: "Someone chosen to be told is not a role of the school." };
  if (input.repeat_minutes != null && !whole(input.repeat_minutes, 60 * 24 * 30)) return { ok: false, said: "Repeat every: a whole number of minutes, or leave it empty." };
  if (!whole(input.max_reminders, 20)) return { ok: false, said: "Reminders at most: a whole number from 1 to 20." };
  if (input.auto_close_days != null && !whole(input.auto_close_days, 365)) return { ok: false, said: "Closes itself after: a whole number of days, or leave it empty." };
  try {
    await kept(me.id ?? "", input.reason.trim() || "Changed on Setup › Tickets", (tx) =>
      tx`update ticket_level set label = ${input.label.trim()}, reply_minutes = ${input.reply_minutes}, clock = ${input.clock}, owner_role = ${input.owner_role || null},
           escalate_roles = ${input.escalate_roles}::text[], repeat_minutes = ${input.repeat_minutes}, max_reminders = ${input.max_reminders}, auto_close_days = ${input.auto_close_days}, updated_at = now()
         where tenant_id = ${school()} and level = ${input.level}`);
  } catch (e) {
    return { ok: false, said: words(e) };
  }
  revalidatePath("/setup/tickets");
  return { ok: true, said: "Saved. Tickets opened from now on follow it." };
}

export type TypeInput = { code: string; group_label: string; label: string; level: number; active: boolean; reason: string };

/** A type's group, name, starting level and whether it is in use. A type is never deleted: stopping it keeps the tickets that have it. */
export async function saveType(input: TypeInput): Promise<Saved> {
  const me = await requireStaff();
  await mustHold("setup");
  if (!CODE.test(input.code)) return { ok: false, said: "That type is not on the list." };
  if (!input.label.trim() || !input.group_label.trim()) return { ok: false, said: "Give the type a group and a name." };
  if (!Number.isInteger(input.level) || input.level < 1 || input.level > 4) return { ok: false, said: "A level is 1 to 4." };
  try {
    await kept(me.id ?? "", input.reason.trim() || "Changed on Setup › Tickets", (tx) =>
      tx`update ticket_type set group_label = ${input.group_label.trim()}, label = ${input.label.trim()}, level = ${input.level}, active = ${input.active}, updated_at = now()
         where tenant_id = ${school()} and code = ${input.code}`);
  } catch (e) {
    return { ok: false, said: words(e) };
  }
  revalidatePath("/setup/tickets");
  return { ok: true, said: "Saved." };
}

/** A new type: its code is made from its name (lower-case words joined by _); it goes at the end of the list. */
export async function addType(input: { group_label: string; label: string; level: number; reason: string }): Promise<Saved> {
  const me = await requireStaff();
  await mustHold("setup");
  const code = input.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^[0-9]+/, "");
  if (!input.label.trim() || !input.group_label.trim()) return { ok: false, said: "Give the type a group and a name." };
  if (!CODE.test(code)) return { ok: false, said: "Use letters in the name, so it can be told apart." };
  if (!Number.isInteger(input.level) || input.level < 1 || input.level > 4) return { ok: false, said: "A level is 1 to 4." };
  const [dup] = await sql<{ n: number }[]>`select count(*)::int as n from ticket_type where tenant_id = ${school()} and code = ${code}`;
  if (dup.n) return { ok: false, said: "There is a type with that name already." };
  try {
    await kept(me.id ?? "", input.reason.trim() || "Added on Setup › Tickets", (tx) =>
      tx`insert into ticket_type (tenant_id, code, group_label, label, level, ord)
         values (${school()}, ${code}, ${input.group_label.trim()}, ${input.label.trim()}, ${input.level}, (select coalesce(max(ord), 0) + 1 from ticket_type where tenant_id = ${school()}))`);
  } catch (e) {
    return { ok: false, said: words(e) };
  }
  revalidatePath("/setup/tickets");
  return { ok: true, said: "Added." };
}
