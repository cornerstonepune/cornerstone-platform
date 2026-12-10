import { sql } from "@/lib/db";

/** Each class's grade code (school_class.grade_code), so a class cell can wear its stage as a GradeChip (ADR 0213 amendment, PR 1464). */
export async function classGrades(ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await sql<{ id: string; grade: string }[]>`select id::text as id, grade_code as grade from school_class where id = any(${[...ids]}::uuid[])`;
  return new Map(rows.map((r) => [r.id, r.grade]));
}
