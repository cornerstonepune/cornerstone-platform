import { sql } from "@/lib/db";
import { seesClass, seesSheet, type Who } from "@/lib/reach";

/** How many children's papers the assessment `key` holds, when the person sees all of it (so may leave a question out of the marks of all of
 *  them, ADR 0168); null when some of it is not theirs. One question, over the very papers the engine writes over (`paper_assessment`):
 *  every one of them, whoever's, must be seen, and the class too (a person's own reads show only the copies they see, so an educator of another
 *  class who put in one child's paper does not speak for the others). */
export async function childrenIfAll(me: Who, key: string): Promise<number | null> {
  const section = key.split("~")[1] || null;
  const [r] = await sql<{ ok: boolean | null; children: number }[]>`
    select coalesce(bool_and(${seesSheet(me, sql`sheet_instance_id`)}), false) and ${section ? seesClass(me, sql`${section}`) : sql`true`} as ok,
           count(distinct child_id)::int as children
    from paper_assessment where assessment_key = ${key}`;
  return r?.ok ? r.children : null;
}
