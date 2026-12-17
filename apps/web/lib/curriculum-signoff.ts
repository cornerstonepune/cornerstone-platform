import { sql } from "./db";
import { staffList } from "./queries";
import { taughtAs } from "./taught-as";

// The sign-off page's reads (#1360): what the machine linked to the Cambridge statements of one grade, split into what needs the signer,
// what looks fine, and the objectives with no code; the question kinds tagged to objectives; and who signed when. Counted from the tables;
// the rules (an odd link) are read here and the writes are the engine's (`/curriculum/sign-off`). The Cambridge words are read, never stored.

export type Link = { lo: string; title: string; taught_as: string | null; relation: string; source: string; framework: string; statement: string; printed: string; level: string; words: string };
export type Odd = { link: Link; why: string };
export type Kind = {
  key: string; // "<skill set>/<template>"
  status: "checked" | "sent_back" | "live";
  lo: string;
  title: string;
  /** The kind's topic name in the skill map, the name educators taught it under ("Taught as"). */
  taught: string | null;
  reason: string;
  examples: string[];
  options: { code: string; title: string }[];
};
export type Signoff = {
  grade: string;
  grades: string[];
  subject: string;
  signer: string | null;
  statements: number;
  held: number;
  odd: Odd[];
  unheld: { framework: string; statement: string; printed: string; level: string; words: string }[];
  fine: Link[];
  noCode: { code: string; title: string; unit: string | null }[];
  sentBack: Kind[];
  checked: Kind[];
  live: number;
  signedLinks: number;
  signedBy: string | null;
  signedAt: Date | null;
};

type Row = Link & { objectives: number };
const val = async <T>(key: string): Promise<T | null> => (await sql<{ value: T }[]>`select value from config where key = ${key}`)[0]?.value ?? null;

/** The printed line of a question the way the engine prints it (w2_print/focus_paper.question_text), for the two examples of a kind. */
export function printed(x: { stem: string | null; fmt: string; spec: Record<string, unknown> }): string {
  const sp = x.spec ?? {};
  const minus = (s: unknown) => String(s).replace("-", "−");
  if (x.fmt === "missing_digit" && "c" in sp) return `${sp.a} ${minus(sp.op)} ${sp.b} = ${sp.c}`;
  if (x.stem) return x.stem;
  if (typeof sp.text === "string" && sp.text) return sp.text;
  const nums = (sp.addends as unknown[] | undefined) ?? [sp.a, sp.b];
  return `${nums.join(` ${minus(sp.op ?? "+")} `)} = ?${sp.layout === "column" ? " (in columns)" : ""}`;
}

export async function signoff(gradeAsked: string | undefined): Promise<Signoff | null> {
  const scope = await val<{ subject?: string; grades?: string[] }>("curriculum.scope");
  const grades = scope?.grades ?? [];
  const subject = scope?.subject ?? "";
  if (!subject || !grades.length) return null;
  const grade = gradeAsked && grades.includes(gradeAsked) ? gradeAsked : grades[0];
  const [bands, rules, signer] = await Promise.all([
    val<Record<string, string[]>>("stmt.band_level"),
    val<Record<string, { kinds: string[]; levels: string[]; subject?: string }>>("stmt.scope"),
    val<string>(`curriculum.signer.${subject}`),
  ]);
  const mine = bands?.[grade] ?? [];
  const fws = Object.entries(rules ?? {}).filter(([, r]) => r.subject === subject);
  const frameworks = fws.map(([f]) => f);
  const kinds = [...new Set(fws.flatMap(([, r]) => r.kinds))];
  const levels = [...new Set(fws.flatMap(([, r]) => r.levels.filter((l) => mine.includes(l))))];
  const first = mine[0];

  const [sts, links, objectives, kindRows, approvals] = await Promise.all([
    sql<{ framework: string; statement: string; printed: string; level: string; words: string }[]>`
      select framework_code as framework, code as statement, coalesce(printed_code, code) as printed, level_code as level, coalesce(text, '') as words
      from framework_statement where framework_code = any(${frameworks}) and kind = any(${kinds}) and level_code = any(${levels})
      order by framework_code, ord nulls last, code`,
    sql<Row[]>`
      select os.lo_code as lo, lo.title, ${taughtAs("lo")} as taught_as, os.relation, os.source, os.framework_code as framework, os.statement_code as statement,
        coalesce(s.printed_code, s.code) as printed, s.level_code as level, coalesce(s.text, '') as words, 0 as objectives
      from objective_statement os
      join learning_objective lo on lo.tenant_id = os.tenant_id and lo.code = os.lo_code and not lo.retired and lo.band = ${grade} and lo.subject_code = ${subject}
      join framework_statement s on s.tenant_id = os.tenant_id and s.framework_code = os.framework_code and s.code = os.statement_code
      where os.framework_code = any(${frameworks}) and os.relation in ('meets', 'partly_meets', 'extends')
      order by s.ord nulls last, s.code, os.lo_code`,
    sql<{ code: string; title: string; unit: string | null }[]>`
      select lo.code, lo.title, lo.unit from learning_objective lo
      where not lo.retired and lo.band = ${grade} and lo.subject_code = ${subject}
        and not exists (select 1 from objective_statement os where os.tenant_id = lo.tenant_id and os.lo_code = lo.code
          and os.framework_code = any(${frameworks}) and os.relation in ('meets', 'partly_meets', 'extends'))
        and not exists (select 1 from config c where c.key = 'curriculum.no_statement.' || lo.code and c.value <> '""'::jsonb)
      order by lo.unit_code nulls last, lo.unit_ord nulls last, lo.code`,
    sql<(Omit<Kind, "key" | "examples" | "options"> & { skill_set_code: string; template: string; examples: { stem: string | null; fmt: string; spec: Record<string, unknown> }[]; options: { code: string; title: string }[] })[]>`
      select q.skill_set_code, q.template, q.status, q.lo_code as lo, lo.title, q.reason,
        (select s.name from skill s where s.tenant_id = q.tenant_id and s.code = q.skill_set_code) as taught,
        coalesce((select jsonb_agg(jsonb_build_object('stem', x.stem, 'fmt', x.fmt, 'spec', x.spec) order by x.item_key)
          from (select stem, fmt, spec, item_key from item i where i.id in (
                  -- two examples picked by id from item_slim_idx alone, then read: ordering every question of a skill set by
                  -- item_key read the whole set from the 140 MB table (12 s on live for G2, 11 Dec 2026)
                  (select j.id from item j where j.tenant_id = q.tenant_id and j.skill_set_code = q.skill_set_code
                     and j.template = q.template and j.status = 'active' order by j.id limit 2)
                  union all
                  (select j.id from item j where q.template = 'legacy' and j.tenant_id = q.tenant_id and j.skill_set_code is null
                     and j.template = 'legacy' and j.status = 'active'
                     and j.rung_code = (select k.rung_code from skill k where k.tenant_id = q.tenant_id and k.code = q.skill_set_code)  -- ADR 0201
                     order by j.id limit 2))
                order by item_key limit 2) x), '[]') as examples,
        case when q.status <> 'sent_back' then '[]'::jsonb else coalesce((select jsonb_agg(o order by o->>'code') from (
          select distinct jsonb_build_object('code', o.code, 'title', o.title) as o from skill_registry_link l
          join learning_objective_skill los on los.tenant_id = l.tenant_id and los.skill_code = l.registry_skill
          join learning_objective o on o.tenant_id = l.tenant_id and o.code = los.lo_code
          where l.skill_code = q.skill_set_code and o.band = ${grade} and o.subject_code = ${subject} and not o.retired) z), '[]') end as options
      from question_objective q
      join learning_objective lo on lo.tenant_id = q.tenant_id and lo.code = q.lo_code and not lo.retired and lo.band = ${grade} and lo.subject_code = ${subject}
      where q.status in ('checked', 'sent_back', 'live') order by q.skill_set_code, q.template`,
    sql<{ by: string; at: Date; statements: number | null }[]>`
      select "by", created_at as at, (detail->>'statements')::int as statements from approval
      where kind = 'curriculum_link' and target like ${`${grade}~${subject}~%`} and decision = 'approved' and detail ? 'statements' order by created_at desc`,
  ]);

  const byStatement = new Map<string, Row[]>();
  for (const l of links) byStatement.set(`${l.framework}/${l.statement}`, [...(byStatement.get(`${l.framework}/${l.statement}`) ?? []), l]);
  const odd: Odd[] = [];
  const fine: Link[] = [];
  for (const group of byStatement.values()) {
    for (const l of group) {
      if (l.source !== "machine") continue;
      const why =
        l.relation === "extends" && l.level !== first ? "Extends a later stage than this grade starts with."
        : group.length === 1 && l.relation === "partly_meets" ? "One objective only, and it covers part of the code."
        : null;
      if (why) odd.push({ link: l, why });
      else fine.push(l);
    }
  }
  const unheld = sts.filter((s) => !byStatement.has(`${s.framework}/${s.statement}`));

  const kindOf = (r: (typeof kindRows)[number]): Kind => ({
    key: `${r.skill_set_code}/${r.template}`, status: r.status, lo: r.lo, title: r.title, taught: r.taught, reason: r.reason,
    examples: r.examples.map(printed), options: r.options,
  });
  const signed = kindRows.filter((r) => r.status === "live");
  const [last] = approvals;
  const who = last ? (await staffList()).find((p) => p.email === last.by) : undefined;
  return {
    grade, grades, subject, signer,
    statements: sts.length,
    held: sts.length - unheld.length,
    odd, unheld, fine, noCode: objectives,
    sentBack: kindRows.filter((r) => r.status === "sent_back").map(kindOf),
    checked: kindRows.filter((r) => r.status === "checked").map(kindOf),
    live: signed.length,
    signedLinks: approvals.reduce((n, a) => n + (a.statements ?? 0), 0),
    signedBy: who?.name ?? last?.by ?? null,
    signedAt: last?.at ?? null,
  };
}
