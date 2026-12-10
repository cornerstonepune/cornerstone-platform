import { sql } from "@/lib/db";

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
