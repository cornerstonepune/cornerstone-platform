import { sql } from "@/lib/db";
import type { Session } from "@/lib/auth";
import { assessmentList, paperList } from "@/lib/queries-papers";
import { paperAnswers, type CaptureAnswer } from "@/lib/queries-read";
import { misconceptionNames } from "@/lib/queries";
import { mistakeName } from "@/lib/mistake-name";
import { childNames } from "@/lib/queries-children";
import { qLabel } from "@/app/(app)/children/assessments/[key]/[roll]/question-label";
import { assessmentKey } from "@/app/(app)/children/assessments/assessment-key";

// The assessment report (ADR 0181): one read of an assessment's signed-off copies and their answers, with every count computed here.
// Only a copy signed off has answers in it; a copy not yet signed off is named and counted nowhere. A left-out answer (ADR 0168) is
// shown as left out and counted nowhere. Children are always in Sr. No. order: there is no rank in this file.

/** One answer's mark: blank, wrong and wrong with working shown stay three (CLAUDE.md), and a left-out answer is a fifth. */
export type Mark = "right" | "working" | "wrong" | "blank" | "left-out";
export const MARKS: Record<Mark, "markRight" | "markWorking" | "markWrong" | "markBlank" | "leftOut"> = {
  right: "markRight", working: "markWorking", wrong: "markWrong", blank: "markBlank", "left-out": "leftOut",
};

export type ReportAnswer = {
  id: string; label: string; asks: string; right: string | null; wrote: string; mark: Mark; mistake: string | null; skill: string | null;
};
export type ReportCopy = {
  roll: string; childId: string | null; name: string; level: string; template: string; settled: boolean; signedOn: string | null; answers: ReportAnswer[];
};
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

/** The assessment `key`, as the person may see it, or null where it is not theirs (the page then says not found). */
export async function loadReport(key: string, me: Session): Promise<Report | null> {
  const [kind, section, week, ...rest] = key.split("~");
  const set = rest.join("~");
  if (!kind || key.split("~").length < 4) return null;
  const filter = { kind, class: section || undefined, week: week || undefined, set: set || undefined };
  const [{ rows: found }, { rows: papers }] = await Promise.all([assessmentList(filter, me), paperList(filter, me.email, me, "roll")]);
  const a = found.find((r) => assessmentKey(r) === key);
  if (!a) return null;
  // one live copy a child; a twin or a spare is not a second child
  const live = papers.filter((p) => !p.spare && !p.extra && p.stage !== "replaced" && p.roll_no);
  const copiesOf = [...new Map(live.map((p) => [p.roll_no!, p])).values()];
  const ids = copiesOf.map((p) => p.id);
  const [facts, names, mistakes] = await Promise.all([
    ids.length
      ? sql<{ id: string; template: string; items: string[]; signed: string | null }[]>`
          select si.id::text as id, si.sheet_template_id::text as template, (select coalesce(array_agg(x::text), '{}') from sheet_template t, unnest(t.item_ids) x where t.id = si.sheet_template_id) as items,
                 (select to_char(max(r.confirmed_at) at time zone 'Asia/Kolkata', 'YYYY-MM-DD') from item_result r join capture c on c.id = r.capture_id
                  where c.sheet_instance_id = si.id and c.superseded_by is null) as signed
          from sheet_instance si where si.id = any(${ids}::uuid[])`
      : [],
    childNames(copiesOf.flatMap((p) => (p.child_id ? [p.child_id] : [])), me.email),
    misconceptionNames(),
  ]);
  const fact = new Map(facts.map((f) => [f.id, f]));
  const copies = await Promise.all(
    copiesOf.map(async (p): Promise<ReportCopy> => {
      const settled = p.stage === "signed off";
      const answers = settled ? [...(await paperAnswers(p.id))] : [];
      // a person's naming of the mistake (code "NONE": no mistake), else the answer's first misconception
      const named = answers.length
        ? await sql<{ id: string; item: string; code: string | null }[]>`
            select id::text as id, item_id::text as item, (select e.value ->> 'code' from jsonb_each(named_mistakes) e limit 1) as code
            from item_result where id = any(${answers.map((x) => x.id)}::uuid[])`
        : [];
      const code = new Map(named.map((n) => [n.id, n.code]));
      // the paper's own order of questions (its template's), not the order the photographs were read in
      const items = fact.get(p.id)?.items ?? [];
      const at = new Map(named.map((n) => [n.id, items.indexOf(n.item) < 0 ? items.length : items.indexOf(n.item)]));
      answers.sort((x, y) => at.get(x.id)! - at.get(y.id)!);
      return {
        roll: p.roll_no!,
        childId: p.child_id,
        name: (p.child_id && names.get(p.child_id)) || "",
        level: p.level ?? "",
        template: fact.get(p.id)?.template ?? "",
        settled,
        signedOn: fact.get(p.id)?.signed ?? null,
        answers: answers.map((x, i) => {
          const mark = markOf(x);
          const c = code.get(x.id) ?? x.misconception_codes[0] ?? null;
          return {
            id: x.id,
            label: String(qLabel(x, i)),
            asks: x.asks ?? x.question,
            right: x.answer,
            wrote: x.human_read ?? x.read ?? "",
            mark,
            mistake: mark !== "right" && mark !== "left-out" && c && c !== "NONE" ? mistakeName(mistakes, c, x.op, x.skill_code) : null,
            skill: x.set_name,
          };
        }),
      };
    }),
  );
  return { key, title: a.title, copies: copies.sort(byRoll) };
}
