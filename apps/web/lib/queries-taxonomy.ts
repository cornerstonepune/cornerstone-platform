import { unstable_cache } from "next/cache";
import { sql } from "./db";

// The worksheet library read by the school team's taxonomy (goals/s12-worksheets-by-taxonomy.yaml). Which
// cases a question is comes from `item.case_codes`, measured by the engine and held true by `engine audit`;
// nothing here decides it.

export type Place = { set: string; name: string; level: string };
export type Held = Place & { worksheets: number; questions: number; codes: string[] };
export type TaxonomyCase = {
  code: string;
  section: string;
  section_name: string;
  label: string;
  example_text: string;
  set_at: Place[]; // the levels whose rule names this case
  held: Held[]; // where its questions sit on live library worksheets, the most first
};

/** Every case of the addition and subtraction document — the one this screen reads — in its order, with the levels
 *  set for it and the worksheets holding it. Multiplication and division's cases are the other document's rows
 *  (`taxonomy_case.taxonomy`, goals/md1-taxonomy-rows.yaml); both number a §4, §7, §8, §9 and §11. */
async function readTaxonomyMap(): Promise<TaxonomyCase[]> {
  return sql<TaxonomyCase[]>`
    with set_at as (
      select c.code, jsonb_agg(jsonb_build_object('set', s.code, 'name', s.name, 'level', l.difficulty)
                               order by s.code, o.ord) as places
      from skill s
      join skill_level l on l.tenant_id = s.tenant_id and l.skill_code = s.code
      left join difficulty o on o.tenant_id = s.tenant_id and o.code = l.difficulty
      cross join lateral jsonb_array_elements_text(coalesce(l.rule -> 'check' -> 'cases', '[]'::jsonb)) c(code)
      group by c.code
    ),
    held as materialized (
      select x as code, t.skill_set_code as set, s.name, t.difficulty as level,
             count(distinct t.id)::int as worksheets, count(*)::int as questions,
             (array_agg(distinct t.code order by t.code))[1:3] as codes -- three named, the rest "…" (the level page lists them): 8 made the page 1 MB
      from sheet_template t
      join skill s on s.tenant_id = t.tenant_id and s.code = t.skill_set_code
      cross join lateral unnest(t.item_ids) u(id)
      join item i on i.id = u.id -- read on item_cases_idx alone (ADR 0215): 27,000 lookups that read no table row
      cross join lateral unnest(i.case_codes) x
      where t.source = 'library' and t.retired_at is null
      group by x, t.skill_set_code, s.name, t.difficulty
    )
    select tc.code, tc.section, tc.section_name, tc.label, tc.example_text,
           coalesce(sa.places, '[]'::jsonb) as set_at,
           coalesce((select jsonb_agg(jsonb_build_object('set', h.set, 'name', h.name, 'level', h.level,
                                                         'worksheets', h.worksheets, 'questions', h.questions,
                                                         'codes', h.codes) order by h.questions desc, h.set)
                     from held h where h.code = tc.code), '[]'::jsonb) as held
    from taxonomy_case tc
    left join set_at sa on sa.code = tc.code
    where tc.taxonomy = 'ADD_SUB'
    order by string_to_array(tc.section, '.')::int[], tc.code`;
}

/** Library worksheets that hold none of this document's cases — multiplication, explaining a claim — outside it. */
async function readWorksheetsOutside(): Promise<number> {
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from sheet_template t
    where t.source = 'library' and t.retired_at is null
      and not exists (select 1 from unnest(t.item_ids) u(id) join item i on i.id = u.id
                      join taxonomy_case tc on tc.tenant_id = i.tenant_id and tc.code = any(i.case_codes)
                      where tc.taxonomy = 'ADD_SUB')`;
  return n;
}

// Both reads walk every question of every library worksheet (~27,000 index lookups, 1.6 s on live, 5 s when the index is cold), and
// only the engine makes or retires library worksheets (the website writes none). So they are kept, as lib/curriculum-cache.ts keeps the
// curriculum, and read afresh `LIBRARY_SECONDS` after: an engine run's new worksheets show within ten minutes. Nothing here reads who
// is asking: the school's library is one; who may open the page is asked per request (`needRight`).
export const LIBRARY_TAG = "worksheet-library";
const LIBRARY_SECONDS = 600;
const kept = { revalidate: LIBRARY_SECONDS, tags: [LIBRARY_TAG] };
export const taxonomyMap = unstable_cache(readTaxonomyMap, ["taxonomy-map"], kept);
export const worksheetsOutsideTaxonomy = unstable_cache(readWorksheetsOutside, ["worksheets-outside-taxonomy"], kept);

/** The cases one worksheet holds, and how many of its questions are each. */
export async function worksheetCases(code: string): Promise<{ code: string; label: string; section: string; n: number }[]> {
  return sql`
    select tc.code, tc.label, tc.section, count(*)::int as n
    from sheet_template t
    cross join lateral unnest(t.item_ids) u(id)
    join item i on i.id = u.id
    cross join lateral unnest(i.case_codes) x
    join taxonomy_case tc on tc.tenant_id = t.tenant_id and tc.code = x
    where t.code = ${code}
    group by tc.code, tc.taxonomy, tc.label, tc.section
    order by tc.taxonomy, string_to_array(tc.section, '.')::int[], tc.code`;
}

/** Where a case stands against the worksheets: on the level set for it, a pattern across levels, or not. */
export function standing(c: TaxonomyCase): "on its level" | "across levels" | "away from its level" | "on no worksheet" {
  if (c.held.length === 0) return "on no worksheet";
  if (c.set_at.length === 0) return "across levels";
  const at = new Set(c.set_at.map((p) => `${p.set}|${p.level}`));
  return c.held.some((h) => at.has(`${h.set}|${h.level}`)) ? "on its level" : "away from its level";
}
