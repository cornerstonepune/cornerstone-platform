import { cache } from "react";
import { sql } from "@/lib/db";
import { school, today } from "@/lib/queries-coordinator";

// The school's roll in one place (ADR 0271). Children, Families and Fees each count a different, correct thing; before this,
// each page said its own number with nothing tying them together (Children 133, Families 144 children in 132 families, Fees
// 132 children in 120 families on 20 Dec), so they read as a mismatch. One definition, and every page that shows a count
// says how it sits inside the roll:
//   on the roll      = an active child in a family (Families counts these)
//   in a class       = on the roll and in a class this year (Children counts these)
//   daycare only     = no class; this year's programme is daycare with no grade (ADR 0194)
//   joining          = no class, not daycare only this year, placed in a later year: a grade, or daycare only (a daycare-only
//                      child admitted for next year, 21 Dec: Mahika was counted as "no class yet", a record to fix)
//   no class yet     = the rest: a record to fix
//   charged          = children with a fee line in the fee year (Fees counts these, and their families)
//   no fee           = in a class but with no fee line in that year (a staff family, say)
// Reads no name.

export type Roll = {
  families: number;
  children: number;
  inClass: number;
  joining: number;
  daycare: number;
  noClass: number;
};
export type FeeRoll = { year: string; children: number; families: number; noFee: number };

export const schoolRoll = cache(async (): Promise<Roll> => {
  const [r] = await sql<Roll[]>`
    with now_year as (select id from academic_year where tenant_id = ${school()} and starts_on <= ${today()} order by starts_on desc limit 1),
    kids as (
      select c.id, c.class_id is not null as in_class,
             exists (select 1 from year_programme yp join academic_year y on y.id = yp.academic_year_id
                     where yp.child_id = c.id and y.starts_on > ${today()} and (yp.grade_code is not null or yp.daycare)) as later,
             exists (select 1 from year_programme yp where yp.child_id = c.id and yp.academic_year_id = (select id from now_year)
                     and yp.grade_code is null and yp.daycare) as care
      from child_now c
      where c.tenant_id = ${school()} and c.active and exists (select 1 from family_child fc where fc.child_id = c.id)
    )
    select (select count(distinct fc.family_id)::int from family_child fc join kids k on k.id = fc.child_id) as families,
           count(*)::int as children,
           count(*) filter (where in_class)::int as "inClass",
           count(*) filter (where not in_class and care)::int as daycare,
           count(*) filter (where not in_class and not care and later)::int as joining,
           count(*) filter (where not in_class and not care and not later)::int as "noClass"
    from kids`;
  return r;
});

/** One fee year against the roll: the children with a line in it, their families, and the children in a class with none. */
export const feeRoll = cache(async (planId: string): Promise<FeeRoll> => {
  const [r] = await sql<FeeRoll[]>`
    with charged as (select distinct family_id, child_id from fee_charge where tenant_id = ${school()} and plan_id = ${planId}::uuid)
    select (select year_label from fee_plan where id = ${planId}::uuid) as year,
           (select count(distinct child_id)::int from charged where child_id is not null) as children,
           (select count(distinct family_id)::int from charged) as families,
           (select count(*)::int from child_now c where c.tenant_id = ${school()} and c.active and c.class_id is not null
              and exists (select 1 from family_child fc where fc.child_id = c.id)
              and not exists (select 1 from charged x where x.child_id = c.id)) as "noFee"`;
  return r;
});

const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;

/** The roll in one line, the same words on every page: "144 children in 132 families: 133 in a class, 1 joining next year,
 *  10 in daycare only." Parts that are nought are left out. */
export function rollWords(r: Roll): string {
  const parts = [
    `${r.inClass} in a class`,
    r.joining ? `${r.joining} joining next year` : "",
    r.daycare ? `${r.daycare} in daycare only` : "",
    r.noClass ? `${r.noClass} with no class yet` : "",
  ].filter(Boolean);
  return `${n(r.children, "child", "children")} in ${n(r.families, "family", "families")}: ${parts.join(", ")}.`;
}

/** A fee year against the roll: "Fees 2026-27 charge 132 children in 120 families; 1 child in a class has no fee line." */
export function feeRollWords(f: FeeRoll): string {
  const none = f.noFee ? `; ${n(f.noFee, "child", "children")} in a class ${f.noFee === 1 ? "has" : "have"} no fee line` : "";
  return `Fees ${f.year} charge ${n(f.children, "child", "children")} in ${n(f.families, "family", "families")}${none}.`;
}

/** The fee year running today (the newest plan that has started), against the roll; null before any plan starts. */
export const feeRollNow = cache(async (): Promise<FeeRoll | null> => {
  const [p] = await sql<{ id: string }[]>`
    select id::text from fee_plan where tenant_id = ${school()} and starts_on <= ${today()} order by starts_on desc limit 1`;
  return p ? feeRoll(p.id) : null;
});
