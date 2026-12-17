import Link from "@/components/link";
import { Answers, kindWords, Question } from "@/components/question";
import { questionKinds } from "@/lib/question-types";
import { CurriculumTabs } from "@/components/curriculum-tabs";
import { Screen } from "@/components/app-frame";
import { FilterBar } from "@/components/filter-bar";
import { Section } from "@/components/section";
import { Tip } from "@/components/tip";
import { levels } from "@/lib/levels";
import { bankGrid, bankTotals, itemCount, items } from "@/lib/queries-bank";
import { deadline } from "@/lib/deadline";
import { Proposals } from "./proposals";
import { requireStaff } from "@/lib/auth";
import { mayUse } from "@/lib/access";
import { gradesOf, ownClasses, scopeOf } from "@/lib/scope";
import { gradeOf, grades } from "@/lib/queries";
import { needRight } from "@/lib/rights";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// eight questions a view: a drawn question is tall, and a page is at most two and a half screens (docs/ux/GOAL.md P6)
const PER_PAGE = 8;
const n = (x: number) => x.toLocaleString("en-IN");

export default async function LibraryPage({ searchParams }: Props) {
  await needRight("assessments");
  const me = await requireStaff();
  const q = await searchParams;
  const find = q.find?.trim().slice(0, 80) || undefined;
  // the questions of what the person's classes have been taught (goals/f1f-taught-per-class.yaml)
  const scope = scopeOf(me);
  // it opens on the person's own grade, every grade one tap away; the coordinator's on every grade
  // (goals/ux6-curriculum-for-the-educator.yaml)
  const [mine, g] = await deadline(Promise.all([gradesOf(ownClasses(me)), grades()]));
  const shown = q.grade === "all" ? [] : mine;
  const gradeWords = shown.map((b) => g.name(b)).join(" and ");
  const filter = { set: q.set, difficulty: q.difficulty, fmt: q.fmt, status: q.status, find, scope, grades: shown };
  const page = Math.max(1, Math.trunc(Number(q.page)) || 1);
  const [grid, totals, total, rows, { order }, { words }] = await deadline(Promise.all([
    bankGrid(scope),
    bankTotals(scope),
    itemCount(filter),
    items(filter, PER_PAGE, (page - 1) * PER_PAGE),
    levels(),
    questionKinds(),
  ]));
  // the stock — each level's count, the removed, every grade's skills — is every member of staff's for now (`mayUse`,
  // goals/ux9c-one-role.yaml); a person with classes of their own reads first one count per skill, of the levels of the
  // grade shown
  const stock = mayUse(me, "stock");
  const ofGrade = (r: (typeof grid)[number]) => order.filter((d) => !shown.length || shown.includes(gradeOf(r, d)));
  const mineGrid = grid
    .map((r) => ({ ...r, n: ofGrade(r).reduce((a, d) => a + (r.counts[d] ?? 0), 0), at: ofGrade(r) }))
    .filter((r) => r.at.length && r.n);
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const chosen = grid.find((r) => r.code === q.set);
  // the bank by skill, a grade at a time (one short list a view): the person's own grade first, else the first
  const bands = [...new Set(grid.map((r) => r.band))];
  const band = q.band === "all" ? "" : q.band && bands.includes(q.band) ? q.band : (mine.find((b) => bands.includes(b)) ?? bands[0] ?? "");
  const stockRows = band ? grid.filter((r) => r.band === band) : grid;
  const kinds = chosen?.fmts ?? [...new Set(grid.flatMap((r) => r.fmts))];

  // Every choice is a link: the URL is the state, so a view can be bookmarked or sent to a colleague.
  const link = (changes: Record<string, string | undefined>) => {
    const merged: Record<string, string | undefined> = { ...q, page: undefined, ...changes };
    const s = new URLSearchParams(Object.entries(merged).filter((e): e is [string, string] => !!e[1])).toString();
    return `/library${s ? `?${s}` : ""}#questions`;
  };
  // Where a question came from, saying only what the choices above do not already fix.
  const caption = (it: { skill_set_name: string | null; difficulty: string | null }) =>
    [chosen ? null : it.skill_set_name, q.difficulty ? null : it.difficulty].filter(Boolean).join(" · ");
  // one list a view (P6): the questions, or the bank counted by skill
  const bySkill = q.view === "skills";
  const viewHref = (v?: string) => {
    const s = new URLSearchParams(Object.entries({ grade: q.grade, view: v }).filter((e): e is [string, string] => !!e[1])).toString();
    return `/library${s ? `?${s}` : ""}`;
  };
  // an answer that is one number reads as a number, right-aligned under its heading
  const oneNumber = (it: (typeof rows)[number]) => it.responses.length === 1 && !it.responses[0].label && it.responses[0].answer !== null && /^[\d,.\-−]+$/.test(String(it.responses[0].answer)) && !it.responses[0].tolerance;

  return (
    <>
    <CurriculumTabs counts={false} />
    <Screen
      stage="Curriculum · question bank"
      title="Question bank"
      purpose={`${n(totals.active)} questions ready to print, of the bank's ${n(totals.bank)}. Open one to see it as it prints.`}
      next={{ href: "/setup/question-bank", label: "Question bank" }}
      details={{ href: "/setup/question-bank", label: "The bank by skill and level" }}
    >
      {q.error ? (
        <p role="alert" className="text-[length:var(--text-label)]">
          {q.error}
        </p>
      ) : null}
      <div role="group" aria-label="View" data-segments="view" className="b-seg mb-[var(--space-3)] w-fit max-w-full min-w-0 overflow-x-auto">
        <Link href={viewHref()} aria-current={bySkill ? undefined : "true"} data-seg="all">
          Questions <b>{n(total)}</b>
        </Link>
        <Link href={viewHref("skills")} aria-current={bySkill ? "true" : undefined} data-seg="skills">
          By skill <b>{n(bySkill || !scope.classes || q.grade === "all" ? grid.length : mineGrid.length)}</b>
        </Link>
      </div>
      {bySkill ? (<>
      <Section title="What the bank is" label="What the bank is">
        <div className="grid max-w-3xl gap-[var(--space-2)]">
          <p>
            Every question the engine has made and checked: {n(totals.bank)} today, at {order.slice(0, -1).join(", ")} and {order.at(-1)}.{" "}
            {n(totals.active)} of them are of the {grid.length} skills taught in a class, the ones a child can be given now; they are the ones below.
          </p>
          <p>
            The engine makes each question from its skill&rsquo;s own rule for that level, and a computer checks every answer, and every wrong answer a
            mistake would produce, before the question is kept. Any member of staff can reword a question or remove it.
          </p>
          <p>
            Every question belongs to one skill and one level, is one kind (a column sum, a word problem, a number wall) and sits on at least one numbered
            worksheet. Open one to see it as it prints, with every wrong answer it can catch.
          </p>
        </div>
      </Section>
      <Proposals />
      {scope.classes && q.grade !== "all" ? (
        <Section title={`What is in the bank${gradeWords ? ` for ${gradeWords}` : ""}`} count={n(mineGrid.reduce((a, r) => a + r.n, 0))} why="Only skills taught are counted here; Curriculum counts every skill of the grade, taught or not." aside={<Link href="/library?view=skills&grade=all">Every grade</Link>}>
          {/* Curriculum counts every skill of a grade, taught or not, so the two totals differ (goals/ux8c-one-word.yaml) */}
          <div className="data-table" tabIndex={0}>
            <table className="grid list steady" aria-label={`${gradeWords || "Every grade"}: questions by skill`}>
              <thead>
                <tr>
                  <th>Skill</th>
                  <th className="num w-24">Kinds</th>
                  <th className="num w-28">Questions</th>
                </tr>
              </thead>
              <tbody>
                {mineGrid.map((r) => (
                  <tr key={r.code} aria-current={r.code === q.set ? "true" : undefined}>
                    <td className="min-w-44 md:whitespace-nowrap" data-label="Skill">
                      <Link href={link({ set: r.code, difficulty: undefined, fmt: undefined })} className={r.code === q.set ? "font-semibold" : undefined}>{r.name}</Link>
                    </td>
                    <td className="num" data-label="Kinds" title={r.fmts.map((f) => kindWords(words, f)).join(" · ")}>{r.fmts.length}</td>
                    <td className="num" data-label="Questions">{n(r.n)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ) : null}
      {stock && !(scope.classes && q.grade !== "all") ? (<>
        <FilterBar
          action="/library"
          keep={{ view: "skills", grade: q.grade }}
          filters={[]}
          segments={{ name: "band", label: "Grade", all: { value: "all", label: "Every grade", count: grid.length }, options: bands.map((b) => ({ value: b, label: g.name(b), count: grid.filter((r) => r.band === b).length })), value: band || "all" }}
        />
        <Section title="What is in the bank" count={`${n(totals.active)} ready · ${n(totals.retired)} removed`} why={<>Each paper is drawn from one cell: a skill set at one level. <Tip term="skill set">A group of skills taught together, at four levels.</Tip></>} aside={mine.length ? <Link href="/library?view=skills">{mine.map((b) => g.name(b)).join(" and ")} only</Link> : <Link href="/children/assessments">See a real paper</Link>}>
          <div className="data-table" tabIndex={0}>
            <table className="grid list steady" aria-label="Questions by skill set and level">
              <thead>
                <tr>
                  <th>Skill set</th>
                  <th className="w-28">Grade</th>
                  <th className="num w-24">Kinds</th>
                  {order.map((d) => (
                    <th key={d} className="num w-24">
                      {d}
                    </th>
                  ))}
                  <th className="num w-24">All</th>
                </tr>
              </thead>
              <tbody>
                {stockRows.map((r) => (
                  <tr key={r.code} aria-current={r.code === q.set ? "true" : undefined}>
                    <td className="min-w-56 md:whitespace-nowrap" data-label="Skill set">
                      <Link href={link({ set: r.code, difficulty: undefined, fmt: undefined })} className={r.code === q.set ? "font-semibold" : undefined}>{r.name}</Link>
                    </td>
                    <td className="whitespace-nowrap" data-label="Grade">{g.name(r.band)}</td>
                    <td className="num" data-label="Kinds" title={r.fmts.map((f) => kindWords(words, f)).join(" · ")}>{r.fmts.length}</td>
                    {order.map((d) => (
                      <td key={d} className="num" data-label={d}>
                        {/* a count opens those questions: the cell is the paper's one source (skill set at one level) */}
                        {r.counts[d] ? (
                          <Link href={link({ view: undefined, set: r.code, difficulty: d, fmt: undefined })} aria-label={`${r.name}, ${d}: ${r.counts[d]} questions`}>
                            {n(r.counts[d])}
                          </Link>
                        ) : (
                          n(0)
                        )}
                      </td>
                    ))}
                    <td className="num" data-label="All">{n(order.reduce((a, d) => a + (r.counts[d] ?? 0), 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      </>) : null}
      </>) : (
      <Section
        id="questions"
        label="Questions"
        title={`${chosen ? `${chosen.name}${q.difficulty ? ` · ${q.difficulty}` : ""}` : gradeWords ? `${gradeWords}'s questions` : "Every question"}${find ? `, with “${find}”` : ""}`}
        aside={<span className="fact">{total ? `${n((page - 1) * PER_PAGE + 1)}–${n(Math.min(page * PER_PAGE, total))} of ${n(total)}` : "none"}</span>}
      >
        {/* the choices are one filter row over the one table (P6): the level as tags, the grade, kind and state as dropdowns, the words as a search */}
        <FilterBar
          action="/library"
          wrap
          keep={{ set: q.set }}
          segments={{ name: "difficulty", label: "Level", all: { value: "", label: "Any level" }, options: order.map((d) => ({ value: d, label: d })), value: q.difficulty }}
          filters={[
            ...(mine.length ? [{ name: "grade", label: "Grade", all: mine.map((b) => g.name(b)).join(" and "), options: [["all", "Every grade"]] as const, value: q.grade, starting: false }] : []),
            {
              name: "fmt",
              label: "Kind",
              all: "Any kind",
              options: kinds.map((f) => [f, kindWords(words, f)] as const).sort((a, b) => a[1].localeCompare(b[1])),
              value: q.fmt,
            },
            { name: "status", label: "Shows", all: "Ready to print", options: [["retired", "Removed"]] as const, value: q.status },
          ]}
          search={{ name: "find", value: find, placeholder: "Words or numbers", label: "Words or numbers in the question", wide: true }}
        />
        {rows.length === 0 ? (
          <p className="note">No questions match these choices. Try other words, or another level or kind.</p>
        ) : (
          <div className="data-table" tabIndex={0}>
            <table className="grid list steady" aria-label="The questions">
              <thead>
                <tr>
                  <th>Question</th>
                  <th className={rows.every(oneNumber) ? "num w-32" : "num w-96"}>Answer</th>
                  <th className="w-48">Kind</th>
                  <th className="w-40">Worksheets</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((it) => (
                  <tr key={it.item_key}>
                    <td className="min-w-60" data-label="Question">
                      {/* the question, then its skill line under it: one cell of two lines (the probe's rich cell, div > div) */}
                      <div>
                        <div>
                          <Link href={`/setup/question-bank/${it.item_key}`} className="block text-[var(--ink)]">
                            <Question it={it} />
                          </Link>
                        </div>
                        {caption(it) ? <div className="note mt-[var(--space-1)]">{caption(it)}</div> : null}
                      </div>
                    </td>
                    {oneNumber(it) ? (
                      <td className="num" data-label="Answer">{it.responses[0].answer}</td>
                    ) : (
                      <td className="num" data-label="Answer">
                        {/* a worded answer (where the first wrong digit is, a rule) wraps inside its column, never past it */}
                        <div className="whitespace-normal">
                          <Answers it={it} />
                        </div>
                      </td>
                    )}
                    <td className="min-w-28" data-label="Kind">{kindWords(words, it.fmt)}</td>
                    <td data-label="Worksheets">
                      {it.worksheets.length ? (
                        <span className="flex flex-wrap gap-x-[var(--space-2)]">
                          {it.worksheets.map((c) => (
                            <Link key={c} href={`/worksheets/${c}`} className="whitespace-nowrap">
                              {c}
                            </Link>
                          ))}
                        </span>
                      ) : (
                        <span className="note">none</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 ? (
          <nav className="mt-[var(--space-3)] flex flex-wrap items-center gap-[var(--space-4)]" aria-label="Pages of questions">
            {page > 1 ? <Link href={link({ page: String(page - 1) })} className="inline-flex min-h-[var(--tap)] items-center">← Previous {PER_PAGE}</Link> : null}
            <span className="text-[var(--ink-muted)]">
              page {n(page)} of {n(pages)}
            </span>
            {page < pages ? <Link href={link({ page: String(page + 1) })} className="inline-flex min-h-[var(--tap)] items-center">Next {PER_PAGE} →</Link> : null}
          </nav>
        ) : null}
      </Section>
      )}
    </Screen>
    </>
  );
}

