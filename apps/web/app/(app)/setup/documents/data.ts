// Setup › Documents (ADR 0235): the school's documents a signed-in person may open, read through the database's doors, which keep
// each document and its files to who may open it.
import { sql } from "@/lib/db";
import { school } from "@/lib/queries-coordinator";

export type Doc = {
  id: string;
  title: string;
  category: string;
  academic_year: string | null;
  description: string | null;
  see_roles: string[];
  versions: number;
  version_id: string;
  file_name: string;
  mime: string;
  size_bytes: number;
  added_at: Date;
  added_by: string | null;
};
export type Version = { version_id: string; n: number; file_name: string; size_bytes: number; added_at: Date; added_by: string | null };
export type RoleChoice = { code: string; label: string };

export async function documents(): Promise<Doc[]> {
  return sql<Doc[]>`select * from public.documents_list()`;
}
export async function versionsOf(ids: string[]): Promise<Map<string, Version[]>> {
  if (!ids.length) return new Map();
  const rows = await sql<(Version & { document_id: string })[]>`
    select d.id as document_id, v.* from unnest(${ids}::uuid[]) d(id) cross join lateral public.document_versions(d.id) v`;
  const out = new Map<string, Version[]>();
  for (const r of rows) out.set(r.document_id, [...(out.get(r.document_id) ?? []), r]);
  return out;
}
export async function roleChoices(): Promise<RoleChoice[]> {
  return sql<RoleChoice[]>`select code, label from role where tenant_id = ${school()} order by ord, label`;
}
/** The categories offered when adding a document, then any already in use; a new one is typed in. */
export const CATEGORIES = ["Fees", "Admissions", "Policies", "Forms", "Calendars", "Handbooks"];
