import { sql } from "@/lib/db";
import type { Session } from "@/lib/auth";
import { assessmentList, paperList } from "@/lib/queries-papers";
import { paperAnswers, type CaptureAnswer } from "@/lib/queries-read";
import { misconceptionNames } from "@/lib/queries";
import { childReportHref, copyHref, rollShared } from "@/lib/assessment-ui";
import { mistakeName } from "@/lib/mistake-name";
import { childNames } from "@/lib/queries-children";
import { qLabel } from "@/app/(app)/children/assessments/[key]/[roll]/question-label";
import { assessmentKey, assessmentTitle } from "@/app/(app)/children/assessments/assessment-key";

// The assessment report (ADR 0181): one read of an assessment's signed-off copies and their answers, with every count computed here.
// Only a copy signed off has answers in it; a copy not yet signed off is named and counted nowhere. A left-out answer (ADR 0168) is
// shown as left out and counted nowhere. Children are always in Sr. No. order: there is no rank in this file.

/** One answer's mark: blank, wrong and wrong with working shown stay three (CLAUDE.md), and a left-out answer is a fifth. */
export type Mark = "right" | "working" | "wrong" | "blank" | "left-out";
export const MARKS: Record<Mark, "markRight" | "markWorking" | "markWrong" | "markBlank" | "leftOut"> = {
  right: "markRight", working: "markWorking", wrong: "markWrong", blank: "markBlank", "left-out": "leftOut",
};

export type ReportAnswer = {
  id: string; /** the question and box, `item:rid`: what the same question is across copies */ qid: string; /** its question's place on the paper */ at: number; label: string; asks: string; right: string | null; wrote: string; mark: Mark; mistake: string | null; /** the named mistake's code, where one is named */ code: string | null; /** a person named it as no mistake (code NONE) */ none: boolean; /** the question's operation, as `operation_sign` folds it */ op: string | null; /** the part it counts in (an objective's code, else `skill:<name>`) */ part: string; skill: string | null;
  /** the kind of story, in the school's words (`report.story_kinds`), where its question states one */ kind: string | null;
  /** the step a wrong answer went wrong at, worked back from the person's reading (ADR 0203 item 4); null when not worked back or the reading changed since */ workBack: WorkBack | null;
};
export type WorkStep = { a: number; op: string; b: number; got: number; right: number };
export type WorkBack = { code: string; step: number; steps: WorkStep[]; stopped: boolean } | { code?: undefined };
export type ReportCopy = {
  /** the child, once in a report: the child's id, else the Sr. No. */ id: string; roll: string; /** the Sr. No. as a line of them says it, with the name where two children share it */ said: string; /** the way to its report */ report: string; /** the way to its paper */ paper: string; childId: string | null; name: string; level: string; template: string; settled: boolean; signedOn: string | null; answers: ReportAnswer[];
  /** the diagnosis (ADR 0182): each part of the paper, each named mistake, wrong answers with no cause named, what the level asks, the objectives */
  /** the thresholds (`report.*`, `state.repeat_min`) were all in `config`: when not, no diagnosis is made */ thresholded: boolean; parts: PartResult[]; errors: ErrorSeen[]; noCause: number; looksLike: string | null; objectives: string[]; objectivesLinked: boolean;
};
const OTHER = "Other questions";
export type Verdict = "got-it" | "getting-there" | "not-yet";
/** One question type of a paper for one child: right over answered (a left-out answer is counted nowhere). */
/** A part of the paper (ADR 0182, regrouped 10 Dec): the objective its answers are linked to through `evidence_objective`, else the skill
 *  the question's rung belongs to; never the question type's code (old questions' type is "legacy"). `kinds`: the kinds of story inside it. */
export type PartResult = { code: string; words: string; right: number; of: number; verdict: Verdict; objective: string | null; unit: string | null; kinds: KindResult[] };
export type KindResult = { code: string; words: string; right: number; of: number };
/** One named mistake on one paper: seen `state.repeat_min` times is a pattern, once may be a slip. */
export type ErrorSeen = { code: string; name: string; description: string; repair: string; count: number; pattern: boolean; wrote: { label: string; wrote: string; blank: boolean; asks: string; right: string | null; work: WorkStep[]; stopped: boolean }[] };
export type Tally = { right: number; working: number; wrong: number; blank: number; scored: number };

export type Report = { key: string; title: string; copies: ReportCopy[] };

const markOf = (a: CaptureAnswer): Mark =>
  a.left_out ? "left-out"
  : a.status === "correct" ? "right"
  : a.status === "blank" ? "blank"
  : a.working_shown && a.working_shown !== "none" ? "working"
  : "wrong";

/** What the answers count: every one but a left-out answer is scored. */
export const tally = (xs: readonly { mark: Mark }[]): Tally => {
  const n = (m: Mark) => xs.filter((x) => x.mark === m).length;
  return { right: n("right"), working: n("working"), wrong: n("wrong"), blank: n("blank"), scored: xs.length - n("left-out") };
};

const byRoll = (a: { roll: string }, b: { roll: string }) => Number(a.roll) - Number(b.roll) || a.roll.localeCompare(b.roll);

/** The assessment `key`, as the person may see it, or null where it is not theirs (the page then says not found). `who` keeps one child:
 *  by the child where the address names one, else by the Sr. No. (two children may share one, the signed-off paper then first). */
export async function loadReport(key: string, me: Session, who?: { roll: string; child?: string }): Promise<Report | null> {
  const [kind, section, week, ...rest] = key.split("~");
  const set = rest.join("~");
  if (!kind || key.split("~").length < 4) return null;
  const filter = { kind, class: section || undefined, week: week || undefined, set: set || undefined };
  const [{ rows: found }, { rows: papers }] = await Promise.all([assessmentList(filter, me), paperList(filter, me.email, me, "roll")]);
  const a = found.find((r) => assessmentKey(r) === key);
  if (!a) return null;
  // one live copy a child; a twin or a spare is not a second child
  const live = papers.filter((p) => !p.spare && !p.extra && p.stage !== "replaced" && p.roll_no);
  // a signed-off copy is never dropped for an unsigned one; otherwise the later copy in the list stands
  const one = new Map<string, (typeof live)[number]>();
  for (const p of live) {
    // by the child, never the Sr. No.: a child since moved to another class can hold one a child of this class has too
    const had = one.get(p.child_id ?? p.roll_no!);
    if (!had || had.stage !== "signed off" || p.stage === "signed off") one.set(p.child_id ?? p.roll_no!, p);
  }
  const kept = [...one.values()];
  const copiesOf = kept.filter((p) => !who || (who.child ? p.child_id === who.child : p.roll_no === who.roll));
  const ids = copiesOf.map((p) => p.id);
  const [facts, names, mistakes] = await Promise.all([
    ids.length
      ? sql<{ id: string; template: string; items: string[]; signed: string | null }[]>`
          select si.id::text as id, si.sheet_template_id::text as template, (select coalesce(array_agg(x::text), '{}') from sheet_template t, unnest(t.item_ids) x where t.id = si.sheet_template_id) as items,
                 (select to_char(max(r.confirmed_at) at time zone (select z.value #>> '{}' from config z where z.tenant_id = si.tenant_id and z.key = 'school.time_zone'), 'YYYY-MM-DD') from item_result r join capture c on c.id = r.capture_id
                  where c.sheet_instance_id = si.id and c.superseded_by is null) as signed
          from sheet_instance si where si.id = any(${ids}::uuid[])`
      : [],
    childNames(copiesOf.flatMap((p) => (p.child_id ? [p.child_id] : [])), me.email),
    misconceptionNames(),
  ]);
  const fact = new Map(facts.map((f) => [f.id, f]));
  const read = new Map<string, CaptureAnswer[]>();
  await Promise.all(copiesOf.filter((p) => p.stage === "signed off").map(async (p) => void read.set(p.id, [...(await paperAnswers(p.id))])));
  // a person's naming of the mistake, on the reading the answer now has (as the engine's `named` does): code "NONE" is no mistake
  const every = [...read.values()].flat();
  const reading = (x: CaptureAnswer) => x.human_read ?? x.read ?? "";
  const named = every.length
    ? await sql<{ id: string; code: string | null; work_back: WorkBack | null }[]>`
        select u.id::text as id, r.named_mistakes -> u.reading ->> 'code' as code,
               case when r.work_back ->> 'reading' = u.reading then r.work_back end as work_back
        from unnest(${every.map((x) => x.id)}::uuid[], ${every.map(reading)}::text[]) as u(id, reading)
        join item_result r on r.id = u.id`
    : [];
  const code = new Map(named.map((n) => [n.id, n.code]));
  const worked = new Map(named.map((n) => [n.id, n.work_back]));
  const copies = copiesOf.map((p): ReportCopy => {
    const settled = p.stage === "signed off";
    // the paper's own order of questions (its template's), not the order the photographs were read in
    const items = fact.get(p.id)?.items ?? [];
    const at = (x: CaptureAnswer) => (items.indexOf(x.item_id!) < 0 ? items.length : items.indexOf(x.item_id!));
    const answers = (read.get(p.id) ?? []).sort((x, y) => at(x) - at(y));
    const name = (p.child_id && names.get(p.child_id)) || "";
    return {
      id: p.child_id ?? p.roll_no!,
      roll: p.roll_no!,
      said: name && rollShared(p, kept) ? `${p.roll_no} (${name})` : p.roll_no!,
      report: childReportHref(key, p, kept),
      paper: copyHref(key, p, live),
      childId: p.child_id,
      name,
      level: p.level ?? "",
      template: fact.get(p.id)?.template ?? "",
      settled,
      signedOn: fact.get(p.id)?.signed ?? null,
      answers: answers.map((x, i) => {
        const mark = markOf(x);
        const c = code.get(x.id) ?? x.misconception_codes[0] ?? worked.get(x.id)?.code ?? null;
        return {
          id: x.id,
          qid: `${x.item_id}:${x.rid}`,
          at: at(x),
          label: String(qLabel(x, i)),
          asks: x.asks ?? x.question,
          right: x.answer,
          wrote: x.human_read ?? x.read ?? "",
          mark,
          mistake: mark !== "right" && mark !== "left-out" && c && c !== "NONE" ? mistakeName(mistakes, c, x.op, x.skill_code) : null,
          code: mark !== "right" && mark !== "left-out" && c && c !== "NONE" ? c : null,
          none: c === "NONE",
          op: x.op ?? null,
          part: "",
          skill: x.set_name,
          kind: null,
          workBack: mark === "right" || mark === "left-out" ? null : (worked.get(x.id) ?? null),
        };
      }),
      thresholded: false, parts: [], errors: [], noCause: 0, looksLike: null, objectives: [], objectivesLinked: false,
    };
  });
  await diagnose(copies);
  return { key, title: assessmentTitle(a), copies: copies.sort((a, b) => byRoll(a, b) || Number(b.settled) - Number(a.settled) || a.name.localeCompare(b.name)) };
}

type Facts = {
  strong: number | null; notYet: number | null; repeat: number | null;
  items: { id: string; code: string; words: string | null; skill: string | null; kind: string | null }[];
  linked: { id: string; code: string; title: string; unit: string | null }[];
  kinds: Record<string, string> | null;
  levels: { template: string; looks_like: string }[];
  objectives: { template: string; titles: string[] }[];
  mistakes: { code: string; op: string; description: string; repair_hint: string }[];
};

/** The diagnosis of ADR 0182 on each settled copy, from one read of the school's rows: question types, thresholds, mistakes' words, level, objectives. All counts here. */
async function diagnose(copies: ReportCopy[]) {
  const settled = copies.filter((c) => c.settled);
  if (!settled.length) return;
  // an answer with no item id has no question to diagnose: leave it out of the uuid list and the parts
  const hasItem = (a: ReportAnswer) => !a.qid.startsWith("undefined:") && !a.qid.startsWith("null:");
  const items = [...new Set(settled.flatMap((c) => c.answers.filter(hasItem).map((a) => a.qid.split(":")[0])))];
  const templates = [...new Set(settled.map((c) => c.template))];
  const answerIds = settled.flatMap((c) => c.answers.filter(hasItem).map((a) => a.id));
  const codes = [...new Set(settled.flatMap((c) => c.answers.flatMap((a) => (a.code ? [a.code] : []))))];
  const [{ f }] = await sql<{ f: Facts }[]>`
    select json_build_object(
      'strong', (select value::numeric from config where key = 'report.strong_share')::float,
      'notYet', (select value::numeric from config where key = 'report.not_yet_share')::float,
      'repeat', (select value::numeric from config where key = 'state.repeat_min')::float,
      -- each question's words, its rung's skill and its kind of story; an old question's type ("legacy") is never words
      'items', coalesce((select json_agg(json_build_object('id', i.id::text, 'code', i.template,
                                  'words', case when i.template = 'legacy' then null else q.words end,
                                  'skill', (select s.name from skill s where s.tenant_id = i.tenant_id and s.rung_code = i.rung_code order by s.code limit 1),
                                  'kind', i.spec ->> 'structure'))
                         from item i left join question_type q on q.tenant_id = i.tenant_id and q.code = i.template
                         where i.id = any(${items}::uuid[])), '[]'),
      -- each answer's objective through the one shared link view (ADR 0197 item 3): a row per evidence, so one per answer here
      'linked', coalesce((select json_agg(x) from (select distinct on (e.item_result_id) e.item_result_id::text as id, o.code, o.title, u.title as unit
                          from evidence_objective e join learning_objective o on o.tenant_id = e.tenant_id and o.code = e.lo_code
                          left join curriculum_unit u on u.tenant_id = o.tenant_id and u.code = o.unit_code
                          where e.item_result_id = any(${answerIds}::uuid[]) and e.lo_code is not null
                          order by e.item_result_id, o.code) x), '[]'),
      -- the words for a kind of story (seeded report.story_kinds): a kind with no words is not shown
      'kinds', (select value from config where key = 'report.story_kinds' limit 1),
      'levels', coalesce((select json_agg(json_build_object('template', t.id::text, 'looks_like', l.looks_like))
                          from sheet_template t join item i on i.id = t.item_ids[1]
                          join skill_level l on l.tenant_id = t.tenant_id and l.skill_code = t.skill_set_code and l.difficulty = i.difficulty
                          where t.id = any(${templates}::uuid[]) and coalesce(l.looks_like, '') <> ''), '[]'),
      'objectives', coalesce((select json_agg(json_build_object('template', x.template, 'titles', x.titles))
                              from (select t.id::text as template, array_agg(distinct o.title order by o.title) as titles
                                    from sheet_template t cross join lateral unnest(t.item_ids) u(id) join item i on i.id = u.id
                                    cross join lateral unnest(i.skill_codes) s(code)
                                    join learning_objective_skill l on l.tenant_id = i.tenant_id and l.skill_code = s.code
                                    join learning_objective o on o.tenant_id = l.tenant_id and o.code = l.lo_code
                                    where t.id = any(${templates}::uuid[]) group by t.id) x), '[]'),
      'mistakes', coalesce((select json_agg(json_build_object('code', code, 'op', op, 'description', description, 'repair_hint', repair_hint))
                            from misconception where code = any(${codes}::text[])), '[]')) as f`;
  const part = new Map(f.items.map((i) => [i.id, i]));
  const obj = new Map(f.linked.map((l) => [l.id, l]));
  // a mistake has a row for each operation it is seen in: the answer's own operation, else the one for any
  const why = (code: string, op: string | null) => f.mistakes.find((m) => m.code === code && op && m.op === op) ?? f.mistakes.find((m) => m.code === code && m.op === "any") ?? f.mistakes.find((m) => m.code === code);
  const { strong, notYet, repeat } = f;
  if (strong === null || notYet === null || repeat === null) return;
  for (const c of settled) {
    c.thresholded = true;
    // the part an answer counts in: its objective, else its rung's skill, else the question type's own words, else "Other questions"
    const home = (a: ReportAnswer) => {
      const o = obj.get(a.id);
      if (o) return { code: o.code, words: o.title, objective: o.title, unit: o.unit };
      const it = part.get(a.qid.split(":")[0]);
      const words = it?.skill ?? it?.words ?? OTHER;
      return { code: `skill:${words}`, words, objective: null, unit: null };
    };
    for (const a of c.answers) a.part = hasItem(a) ? home(a).code : "";
    // the parts of the paper, in the paper's order, and the kinds of story inside each
    const seen = new Map<string, PartResult>();
    for (const a of c.answers.filter((x) => x.mark !== "left-out" && hasItem(x))) {
      const h = home(a);
      const p = seen.get(h.code) ?? { ...h, right: 0, of: 0, verdict: "not-yet" as Verdict, kinds: [] };
      p.of += 1;
      if (a.mark === "right") p.right += 1;
      const kind = part.get(a.qid.split(":")[0])?.kind ?? null;
      const words = kind ? f.kinds?.[kind] : undefined;
      a.kind = words ?? null;
      if (kind && words) {
        const k = p.kinds.find((x) => x.code === kind) ?? (p.kinds.push({ code: kind, words, right: 0, of: 0 }), p.kinds[p.kinds.length - 1]);
        k.of += 1;
        if (a.mark === "right") k.right += 1;
      }
      seen.set(h.code, p);
    }
    c.parts = [...seen.values()].map((p) => ({ ...p, kinds: p.kinds.length > 1 ? p.kinds : [], verdict: p.right / p.of >= strong ? "got-it" : p.right / p.of < notYet ? "not-yet" : "getting-there" }));
    const by = new Map<string, ReportAnswer[]>();
    for (const a of c.answers) if (a.code) by.set(a.code, [...(by.get(a.code) ?? []), a]);
    c.errors = [...by].map(([code, xs]) => ({
      code, name: xs[0].mistake ?? code, description: why(code, xs[0].op)?.description ?? "", repair: why(code, xs[0].op)?.repair_hint ?? "",
      count: xs.length, pattern: xs.length >= repeat, wrote: xs.map((x) => ({ label: x.label, wrote: x.wrote, blank: x.mark === "blank", asks: x.asks, right: x.right, work: x.workBack?.code ? x.workBack.steps : [], stopped: x.workBack?.code ? x.workBack.stopped : false })),
    })).sort((x, y) => y.count - x.count || x.name.localeCompare(y.name));
    c.noCause = c.answers.filter((a) => (a.mark === "wrong" || a.mark === "working") && !a.code && !a.none).length;
    c.looksLike = f.levels.find((l) => l.template === c.template)?.looks_like ?? null;
    // the objectives its questions are linked to; until any is, the ones its skills may cover, said as such
    const linked = [...new Set(c.parts.flatMap((p) => (p.objective ? [p.objective] : [])))].sort();
    c.objectivesLinked = linked.length > 0;
    c.objectives = linked.length ? linked : (f.objectives.find((o) => o.template === c.template)?.titles ?? []);
  }
}
