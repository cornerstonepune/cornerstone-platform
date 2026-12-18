import { sql } from "@/lib/db";
import { deadline } from "@/lib/deadline";
import { EVERY_CLASS } from "@/lib/scope";
import { skillTaughtFor } from "@/lib/taught";
import type { Measure } from "@/lib/workflows-map";

// The map itself is `lib/workflows-map.ts` (no database: the footer's "How it works" dialog draws it in the browser, ADR 0187).
export * from "@/lib/workflows-map";

export async function measures(): Promise<Record<string, Measure>> {
  const [r] = await sql<
    {
      sets: number; approved: number; items: number; item_sets: number; old_papers: number; old_children: number;
      prescriptions: number; prescribed_at: string | null; worksheets: number; printed: number; approved_packs: number;
      captures: number; captured_at: string | null; answers: number; waiting: number; checked: number;
      evidence: number; graphs: number; corrections: number;
    }[]
  >`
    select
      (select count(*) from skill s where ${skillTaughtFor(EVERY_CLASS, sql`s.tenant_id`, sql`s.code`)})::int as sets,
      (select count(*) from skill s where s.status = 'ratified' and ${skillTaughtFor(EVERY_CLASS, sql`s.tenant_id`, sql`s.code`)})::int as approved,
      (select count(*) from item i join skill_level l on l.tenant_id = i.tenant_id and l.skill_code = i.skill_set_code
        and l.difficulty = i.difficulty where i.source = 'generated' and i.status = 'active')::int as items,
      (select count(distinct i.skill_set_code) from item i join skill_level l on l.tenant_id = i.tenant_id and l.skill_code = i.skill_set_code
        and l.difficulty = i.difficulty where i.source = 'generated' and i.status = 'active')::int as item_sets,
      (select count(*) from capture c join sheet_instance si on si.id = c.sheet_instance_id
         join sheet_template t on t.id = si.sheet_template_id where c.superseded_by is null and t.source = 'legacy')::int as old_papers,
      (select count(distinct si.child_id) from capture c join sheet_instance si on si.id = c.sheet_instance_id
         join sheet_template t on t.id = si.sheet_template_id where c.superseded_by is null and t.source = 'legacy')::int as old_children,
      (select count(*) from prescription)::int as prescriptions,
      (select max(created_at)::text from prescription) as prescribed_at,
      (select count(*) from sheet_template t join skill s on s.tenant_id = t.tenant_id and s.code = t.skill_set_code
        where t.source = 'library' and t.retired_at is null)::int as worksheets,
      (select count(*) from sheet_instance where qr_code like 'CS%')::int as printed,
      (select count(*) from sheet_instance where qr_code like 'CS%' and print_status <> 'new')::int as approved_packs,
      (select count(*) from capture where superseded_by is null)::int as captures,
      (select max(created_at)::text from capture) as captured_at,
      (select count(*) from item_result r join capture c on c.id = r.capture_id where c.superseded_by is null)::int as answers,
      (select count(*) from item_result r join capture c on c.id = r.capture_id
         where c.superseded_by is null and r.state = 'candidate' and r.status in ('unreadable', 'needs_teacher')
           and not exists (select 1 from answer_left_out x where x.item_result_id = r.id))::int as waiting,
      (select count(*) from item_result r join capture c on c.id = r.capture_id where c.superseded_by is null and r.state = 'confirmed')::int as checked,
      (select count(*) from read_correction)::int as corrections,
      (select count(*) from evidence_placed where confirmed_by is not null)::int as evidence,
      (select count(distinct child_id) from child_skill_state where kind = 'written')::int as graphs`;
  return {
    N1: { n: r.sets, words: `skill sets, ${r.approved.toLocaleString("en-IN")} approved`, when: null },
    N2: { n: r.items, words: `questions ready, across ${r.item_sets.toLocaleString("en-IN")} skill sets`, when: null },
    N3: { n: r.old_papers, words: `old papers read in, for ${r.old_children.toLocaleString("en-IN")} children`, when: null },
    N5: { n: r.prescriptions, words: "papers chosen for a child", when: r.prescribed_at },
    N6: { n: r.worksheets, words: `numbered worksheets; ${r.printed.toLocaleString("en-IN")} papers printed for a child`, when: null },
    N7: { n: r.approved_packs, words: `of ${r.printed.toLocaleString("en-IN")} printed papers approved`, when: null },
    N8: { n: r.captures, words: "scans in", when: r.captured_at },
    N9: { n: r.answers, words: `answers read; ${r.waiting.toLocaleString("en-IN")} wait for a person; ${r.corrections.toLocaleString("en-IN")} answers a person corrected`, when: null },
    N10: { n: r.evidence, words: `pieces of evidence; ${r.graphs.toLocaleString("en-IN")} children with a graph`, when: null },
  };
}


/** The live numbers for a page or the dialog: never what holds the map back. Slower than this, or failing, they are said to be not counted
 *  (ADR 0187: the page used to wait on them and showed "This page could not load" when the database took more than 8 seconds). */
export const COUNT_WAIT_MS = 20_000;
export function liveMeasures(): Promise<Record<string, Measure> | null> {
  return deadline(measures(), COUNT_WAIT_MS).catch(() => null);
}
