import { sql } from "@/lib/db";
import { grades } from "@/lib/queries";

/** Each class's grade code (school_class.grade_code), so a class cell can wear its stage as a GradeChip (ADR 0213 amendment, PR 1464). */
export async function classGrades(ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await sql<{ id: string; grade: string }[]>`select id::text as id, grade_code as grade from school_class where id = any(${[...ids]}::uuid[])`;
  return new Map(rows.map((r) => [r.id, r.grade]));
}

/** The same, keyed by the class's label (pages whose rows carry the section, not the class id). */
export async function gradesByLabel(labels: readonly string[]): Promise<Map<string, string>> {
  if (!labels.length) return new Map();
  const rows = await sql<{ label: string; grade: string }[]>`select distinct on (label) label, grade_code as grade from school_class where label = any(${[...labels]}::text[]) order by label, created_at`;
  return new Map(rows.map((r) => [r.label, r.grade]));
}

/** Classes in the school's own order (the `grade` table's order: PG, Nursery, K1, K2, Grade 1, ...), then by label: never the
 *  alphabet, which put Grade 1 before Playgroup (live review 18 Dec). */
export async function inSchoolOrder<T>(items: readonly T[], idOf: (t: T) => string, labelOf: (t: T) => string): Promise<T[]> {
  const [byId, g] = await Promise.all([classGrades(items.map(idOf)), grades()]);
  const ord = (t: T) => g.ord(byId.get(idOf(t)) ?? "");
  return [...items].sort((a, b) => ord(a) - ord(b) || labelOf(a).localeCompare(labelOf(b), "en", { numeric: true }));
}
