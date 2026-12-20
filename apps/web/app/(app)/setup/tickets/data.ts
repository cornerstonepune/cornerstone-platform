// Setup › Tickets (SO-ticket-setup, ADR 0233 item 3): the school's levels and ticket types, read as the rows they are.
import { sql } from "@/lib/db";
import { staffList } from "@/lib/queries";
import { school } from "@/lib/queries-coordinator";

export type Level = { level: number; label: string; reply_minutes: number; clock: "school" | "always"; owner_role: string | null; escalate_roles: string[]; repeat_minutes: number | null; max_reminders: number; auto_close_days: number | null };
export type TType = { code: string; group_label: string; label: string; level: number; active: boolean; ord: number; owner_role: string | null; escalate_roles: string[] | null; class_sees: boolean; words: string[]; example: string | null };
export type RoleChoice = { code: string; label: string };

export async function levels(): Promise<Level[]> {
  return sql<Level[]>`select level, label, reply_minutes, clock, owner_role, escalate_roles, repeat_minutes, max_reminders, auto_close_days from ticket_level where tenant_id = ${school()} order by level desc`;
}
export async function types(): Promise<TType[]> {
  return sql<TType[]>`select code, group_label, label, level, active, ord, owner_role, escalate_roles, class_sees, words, example from ticket_type where tenant_id = ${school()} order by ord, code`;
}
export async function roleChoices(): Promise<RoleChoice[]> {
  return sql<RoleChoice[]>`select code, label from role where tenant_id = ${school()} order by ord, label`;
}

export type Change = { id: string; when: string; who: string; what: string; reason: string };
/** The last changes to levels and types, newest first (change_log, written by the database as a row changes). */
export async function recentChanges(): Promise<Change[]> {
  const [rows, names, roles] = await Promise.all([sql<{ id: string; table_name: string; row_id: string; op: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; staff: string | null; reason: string | null; at: string }[]>`
    select l.id::text, l.table_name, l.row_id, l.op, l.before, l.after, l.staff_id::text as staff, l.reason,
           to_char(l.at at time zone (select value #>> '{}' from config where tenant_id = ${school()} and key = 'school.time_zone'), 'DD-Mon-YYYY HH24:MI') as at
    from change_log l where l.tenant_id = ${school()} and l.table_name in ('ticket_level', 'ticket_type') order by l.at desc, l.id limit 30`, staffList(), roleChoices()]);
  const who = new Map(names.map((p) => [p.id, p.name]));
  const role = new Map(roles.map((r) => [r.code, r.label]));
  // A value as the school would say it (ADR 0270): never null, quotes, brackets or a pattern; a role by its name; a long list as its count.
  const say = (k: string, v: unknown): string => {
    if (v === null || v === undefined || v === "") return "none";
    if (typeof v === "boolean") return v ? "yes" : "no";
    if (Array.isArray(v)) return v.length === 0 ? "none" : /words|pattern|match/.test(k) || v.length > 4 ? `${v.length} ${/words|pattern|match/.test(k) ? "sorting words" : "items"}` : v.map((x) => say(k, x)).join(", ");
    if (typeof v === "object") return "changed";
    const t = String(v);
    return /role/.test(k) ? (role.get(t) ?? t.replace(/_/g, " ")) : t;
  };
  // Inner fields (sort order, code, ids, stamps) never show; a long example is "changed", not pasted whole; an added row says only its name
  // and level, since every field of it is new (the 19 Dec seeding rows ran four lines each).
  const HIDE = new Set(["ord", "code", "id", "tenant_id", "created_at", "updated_at"]);
  return rows.map((r) => {
    const b = r.before ?? {};
    const a = r.after ?? {};
    const name = r.table_name === "ticket_level" ? `Level ${r.row_id}` : `Type ${r.row_id}`; // the code, as u232 pins it
    if (r.op === "insert") {
      const at = r.table_name === "ticket_type" ? `: ${say("label", a.label)}${a.level != null ? `, level ${say("level", a.level)}` : ""}` : "";
      return { id: r.id, when: r.at, who: (r.staff && who.get(r.staff)) || "The school", what: `${name} added${at}`, reason: r.reason ?? "" };
    }
    const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !HIDE.has(k));
    const said = keys
      .filter((k) => JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null))
      .map((k) => (k === "example" ? "example: changed" : `${k.replace(/_/g, " ")}: ${say(k, b[k])} → ${say(k, a[k])}`))
      .join("; ");
    return { id: r.id, when: r.at, who: (r.staff && who.get(r.staff)) || "The school", what: `${name}${r.op === "delete" ? " removed" : `: ${said || "no visible change"}`}`, reason: r.reason ?? "" };
  });
}
