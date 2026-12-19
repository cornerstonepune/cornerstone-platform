// Message templates (ADR 0258, Nimish 18 Dec 2026: "every communication that goes from the system should have a template associated
// with it"). The words of each message the system sends, kept as `config` rows `message.<key>` (seeded once with today's words, then the
// school's: a load never writes over an edit). The engine reads the same rows (engine/core/templates.py); the rules are in
// lib/template-words.ts. Rows only, never a parent's name.
import { sql } from "@/lib/db";
import { school } from "@/lib/queries-coordinator";
import type { Template } from "@/lib/template-words";

export { fill, problems, type Template } from "@/lib/template-words";

const PREFIX = "message.";

/** Every template of the school, by what it is and then its channel. */
export async function templates(): Promise<Template[]> {
  const rows = await sql<{ key: string; value: Omit<Template, "key"> }[]>`
    select key, value from config where tenant_id = ${school()} and starts_with(key, ${PREFIX}) order by key`;
  return rows.map((r) => ({ ...r.value, key: r.key.slice(PREFIX.length) }));
}

/** One template's words, or null when the school has none (the caller then says it cannot send). */
export async function template(key: string): Promise<Template | null> {
  const [r] = await sql<{ value: Omit<Template, "key"> }[]>`select value from config where tenant_id = ${school()} and key = ${PREFIX + key}`;
  return r ? { ...r.value, key } : null;
}

/** Saves an edit of the school's template `key` (subject and body only), with who changed it and when. */
export async function saveTemplate(key: string, subject: string | null, body: string, by: string): Promise<void> {
  await sql`update config set value = value || ${sql.json({ subject, body, changed_by: by, changed_at: new Date().toISOString() })}::jsonb, updated_at = now()
            where tenant_id = ${school()} and key = ${PREFIX + key}`;
}
