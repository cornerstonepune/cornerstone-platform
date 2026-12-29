import Link from "@/components/link";
import { CurriculumTabs } from "@/components/curriculum-tabs";
import { DataTable } from "@/components/data-table";
import { Details } from "@/components/details";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { LevelBars } from "@/components/level-bars";
import { Timeline } from "@/components/timeline";
import { changedLately } from "@/lib/setup-overview";
import { Screen } from "@/components/app-frame";
import { DetailPanel, parseOpen } from "@/components/detail-panel";
import { Answers, Question, kindWords } from "@/components/question";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { levels } from "@/lib/levels";
import { questionKinds } from "@/lib/question-types";
import { bankGridKept, bankTotals, itemCount, items, type BankRow, type ItemRow } from "@/lib/queries-bank";
import { gradeOf, grades } from "@/lib/queries";
import { gradesOf, ownClasses, scopeOf } from "@/lib/scope";
import type { Column } from "@/lib/ux-rules";
import { questionOpened } from "./question-panel";
import { approvalFilter } from "@/components/origin";
import { pickApproval } from "@/lib/origin";
import { needRight } from "@/lib/rights";

type Q = Record<string, string | undefined>;
const HERE = "/setup/question-bank";
const PER_PAGE = 10;
const n = (x: number) => x.toLocaleString("en-IN");
const plain = (it: ItemRow) => it.responses.length > 0 && it.responses.every((r) => r.answer !== null && !r.label && !r.tolerance && /^[-−]?[\d,.]+$/.test(String(r.answer)));

// Question bank, a Workspace (page charter Part C, "Question bank / a question: keep, Workspace"): on the left what is ready to print for
// the skills taught, by level, ten a page; a question opens on the right (`?open=question:<key>`) as it prints, with its answer, the wrong
// answers it catches and, for the coordinator, Correct and Remove; its own address is that panel opened full page. With nothing open the
// right side counts the bank. The statistics (counts by skill and level) are behind a fold (rule 8). Queries are the old library page's.
export default async function QuestionBank({ searchParams }: { searchParams: Promise<Q> }) {
  await needRight("assessments");
  const me = await requireStaff();
  const q = await searchParams;
  const scope = scopeOf(me);
  const [mine, g, lv, { words }, lately] = await deadline(Promise.all([gradesOf(ownClasses(me)), grades(), levels(), questionKinds(), changedLately(3, "assessment")]));
  // two reads of the bank that need nothing of each other, side by side (CP-55)
  const [grid, totals] = await deadline(Promise.all([bankGridKept(), bankTotals()]));
  // a grade filter; a person with classes of their own opens on their grade
  const gradeChoices = g.list.filter((x) => grid.some((r) => r.band === x.code)).map((x): [string, string] => [x.code, x.name]);
  const grade = gradeChoices.some(([c]) => c === q.grade) ? q.grade : q.grade === "all" ? undefined : (mine.find((b) => gradeChoices.some(([c]) => c === b)) ?? gradeChoices[0]?.[0]);
  const inGrade = (r: BankRow) => !grade || lv.order.some((d) => gradeOf(r, d) === grade);
  const inGradeSkills = grid.filter((r) => inGrade(r) && Object.values(r.counts).some(Boolean));
  // a topic narrows the skills (13 Nov 2026: "not even linked to a topic"): the bank is read topic, then skill, then level
  const topics = [...new Map(inGradeSkills.filter((r) => r.topic_code).map((r) => [r.topic_code!, r.topic_name ?? r.topic_code!])).entries()];
  const topic = topics.some(([c]) => c === q.topic) ? q.topic : undefined;
  const skills = inGradeSkills.filter((r) => !topic || r.topic_code === topic);
  const set = skills.some((r) => r.code === q.skill) ? q.skill : undefined;
  const difficulty = lv.order.includes(q.difficulty ?? "") ? q.difficulty : undefined;
  // what each dropdown says it holds: a skill's questions at the levels of the grade shown, a level's across the skills shown
  const levelsOfGrade = (r: BankRow) => lv.order.filter((d) => !grade || gradeOf(r, d) === grade);
  const inSkill = (r: BankRow) => !set || r.code === set;
  const skillCount = (r: BankRow) => levelsOfGrade(r).reduce((a, d) => a + (r.counts[d] ?? 0), 0);
  const levelCount = (d: string) => skills.filter(inSkill).reduce((a, r) => a + (levelsOfGrade(r).includes(d) ? (r.counts[d] ?? 0) : 0), 0);
  const kinds = [...new Set(skills.filter(inSkill).flatMap((r) => r.fmts))].map((f): [string, string] => [f, kindWords(words, f)]).sort((a, b) => a[1].localeCompare(b[1]));
  const fmt = kinds.some(([f]) => f === q.fmt) ? q.fmt : undefined;
  const find = q.q?.trim().slice(0, 80) || undefined;
  const status = q.status === "retired" ? "retired" : undefined;
  const approval = pickApproval(q.approval);
  const page = Math.max(1, Math.trunc(Number(q.page)) || 1);
  const filter = { topic, set, difficulty, fmt, status, find, scope, grades: grade ? [grade] : undefined, approval };
  const [total, rows] = await deadline(Promise.all([itemCount(filter), items(filter, PER_PAGE, (page - 1) * PER_PAGE)]));
  const keep = { grade: q.grade === "all" ? "all" : grade, topic, skill: set, difficulty, fmt, status, approval, q: find };
  const href = (p: number) => {
    const s = new URLSearchParams(Object.entries({ ...keep, page: p > 1 ? String(p) : undefined }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return s.size ? `${HERE}?${s}` : HERE;
  };
  // the address with the filters kept and a question open or none
  const at = (open?: string) => {
    const s = new URLSearchParams(Object.entries({ ...keep, page: page > 1 ? String(page) : undefined, open }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return s.size ? `${HERE}?${s}` : HERE;
  };
  const want = parseOpen(q.open);
  const chosen = want?.kind === "question" ? await questionOpened(me, want.id, { tab: q.tab, closeHref: at(), full: `${HERE}/${want.id}`, back: at(`question:${want.id}`) }) : null;
  const byLevel = lv.order.map((d) => ({ d, n: skills.reduce((a, r) => a + (r.counts[d] ?? 0), 0) }));

  const columns: Column<ItemRow>[] = [
    {
      key: "question",
      label: "Question",
      // a drawn question has no words; the column is the one that opens it, so it never reads as empty (an empty column is not drawn)
      value: (it) => it.stem || it.item_key,
      cell: (it) => (
        // the key is inside the link: a column sum or a drawn question prints no words, and a link with nothing in it is a control no one can see or name
        <Link
          href={at(`question:${it.item_key}`)}
          scroll={false}
          data-question-row=""
          data-open-key={`question:${it.item_key}`}
          aria-current={chosen?.it.item_key === it.item_key ? "true" : undefined}
          className="block"
          title={it.item_key}
          {...(it === rows[0] ? { "data-ux": "action" } : {})}
        >
          {/* the kit's two-line cell (td div div): the question, then its topic and skill under it on purpose (UX owner, 10 Dec) */}
          <div>
            <div>
              <Question it={it} />
            </div>
            <div className="text-[length:var(--text-label)] text-[var(--ink-muted)]" title={it.objective ?? undefined}>
              {[it.topic_name, it.skill_set_name].filter(Boolean).join(" · ")}
            </div>
          </div>
        </Link>
      ),
    },
    {
      key: "answer",
      label: "Answer",
      value: (it) => it.responses.map((r) => r.answer).filter(Boolean).join(" "),
      // a plain number (most answers) reads like every number: one line, on the right; words or parts keep the full drawing
      num: true,
      // words wrap inside the column (a number cell keeps its line): "in words · a teacher reads it" ran 100 px into Level (layout sweep 17 Dec)
      cell: (it) => (plain(it) ? <span className="num whitespace-nowrap">{it.responses.map((r) => r.answer).join(" · ")}</span> : <span className="block whitespace-normal text-left">{<Answers it={it} />}</span>),
      width: "15rem",
    },
    { key: "level", label: "Level", value: (it) => it.difficulty ?? "", width: "6rem" },
    { key: "kind", label: "Kind", value: (it) => kindWords(words, it.fmt), line: true },
    // every question listed is ready to print unless the removed ones are asked for: the column says something only then (rule 4)
    ...(status
      ? [{ key: "status", label: "Status", value: (it: ItemRow) => it.status, cell: (it: ItemRow) => <StatusChip state={it.status === "active" ? "done" : "stopped"} words={it.status === "active" ? "ready" : "removed"} />, status: true, width: "8rem" } satisfies Column<ItemRow>]
      : []),
  ];
  type StatRow = { band: string; grade: string; skills: number; counts: Record<string, number> };
  const stats: StatRow[] = g.list
    .filter((x) => skills.some((r) => r.band === x.code))
    .map((x) => {
      const of = skills.filter((r) => r.band === x.code);
      return { band: x.code, grade: x.name, skills: of.length, counts: Object.fromEntries(lv.order.map((d) => [d, of.reduce((a, r) => a + (r.counts[d] ?? 0), 0)])) };
    });
  const statColumns: Column<StatRow>[] = [
    { key: "grade", label: "Grade", value: (r) => r.grade, width: "7rem" },
    { key: "skills", label: "Skills", value: (r) => r.skills, num: true, width: "4.5rem" },
    ...lv.order.map((d): Column<StatRow> => ({ key: d, label: d, value: (r) => r.counts[d], num: true, width: "6rem" })),
  ];

  return (
    <>
    <CurriculumTabs counts={false} />
    <Screen
      stage={`Grades 1 to 4 · ${n(totals.active)} ready`}
      title="Question bank"
      purpose="Every question in the bank, by skill and level. Open one to read it as it prints."
      details={{ href: "/library", label: "Every question, by kind" }}
      panel={
        <DetailPanel
          open={chosen?.opened ?? null}
          summary={{
            title: "What is in the bank",
            stats: [
              { id: "ready", n: totals.active, line: "ready to print", tone: "ok" },
              { id: "removed", n: totals.retired, line: "removed, kept", tone: "quiet" },
              { id: "skills", n: skills.length, line: skills.length === 1 ? "skill area with questions" : "skill areas with questions" },
            ],
            after: (
              // two columns on a laptop (xl): the levels and what the bank is beside what changed lately, so the foot is one band, not three (P6)
              <div className="grid items-start gap-[var(--space-3)] xl:grid-cols-2">
                <div className="grid gap-[var(--space-3)]">
                  <LevelBars levels={byLevel.map((l, i) => ({ level: i, n: l.n, label: l.d }))} />
                  <Details summary="Read what the bank is" name="what-the-bank-is">
                    <p className="text-[length:var(--text-label)]">
                      Every question a paper can print. The engine makes each question from its skill&rsquo;s rule for that level, and a computer checks every answer before it is kept. A removed question is kept with its reason and never printed again. {n(totals.active)} are ready, {n(totals.retired)} removed.
                    </p>
                  </Details>
                  <div id="statistics">
                    <Details summary="Statistics (counts and worksheets by topic)" name="statistics">
                      <p className="mb-2 text-[length:var(--text-label)] text-[var(--ink-muted)]">Questions ready to print, by grade and level.</p>
                      <DataTable label="Questions by grade and level" columns={statColumns} rows={stats} rowKey={(r) => r.band} more={{ page: 1, href: () => HERE }} />
                    </Details>
                  </div>
                </div>
                {lately.length ? (
                  <section aria-label="Changed lately">
                    <h3 className="mb-[var(--space-1)] text-[length:var(--text-label)]">Changed lately</h3>
                    <Timeline entries={lately.map((c) => ({ kind: c.kind, title: c.title, line: `By ${c.by}`, when: c.at }))} />
                  </section>
                ) : null}
              </div>
            ),
          }}
        />
      }
    >
      <FilterBar
        action={HERE}
        filters={[
          { name: "grade", label: "Grade", value: grade, all: "Every grade", options: gradeChoices, starting: !q.grade },
          { name: "topic", label: "Topic", value: topic, all: "Every topic", options: topics },
          { name: "skill", label: "Skill", value: set, all: "All skills", options: skills.map((r): [string, string] => [r.code, `${r.name} (${n(skillCount(r))})`]) },
          { name: "difficulty", label: "Difficulty", value: difficulty, all: "All", options: lv.order.map((d): [string, string] => [d, `${d} (${n(levelCount(d))})`]) },
          { name: "fmt", label: "Kind", value: fmt, all: "Any kind", options: kinds },
          { name: "status", label: "Status", value: status, all: "Ready to print", options: [["retired", "Removed"]] },
          approvalFilter(approval),
        ]}
        shown={4}
        search={{ name: "q", value: find, placeholder: "Words or code" }}
        keep={{ ...(q.grade === "all" ? { grade: "all" } : {}) }}
      />
      {rows.length === 0 ? (
        <EmptyState next={{ href: HERE, label: "Clear the choices" }}>No questions for this skill yet</EmptyState>
      ) : (
        <DataTable label="Questions" wide columns={columns} rows={rows} rowKey={(it) => it.item_key} more={{ page, href, of: total }} extras={{ attrs: (it) => ({ "data-row": it.item_key }) }} />
      )}
    </Screen>
    </>
  );
}
