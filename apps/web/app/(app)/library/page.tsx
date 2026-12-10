import Link from "@/components/link";
import { Answers, kindWords, Question } from "@/components/question";
import { questionKinds } from "@/lib/question-types";
import { AssessmentTabs } from "@/components/assessment-tabs";
import { Screen } from "@/components/app-frame";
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

const PER_PAGE = 50;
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
  const chip = (k: string, v: string | undefined, label: string) => (
    <Chip key={`${k}-${v ?? ""}`} href={link({ [k]: v })} on={(q[k] ?? "") === (v ?? "")} label={label} />
  );

  return (
    <>
    <AssessmentTabs />
    <Screen
      stage="Question bank · every question"
      title="Every question"
      purpose={`${n(totals.active)} questions ready to print for the skills taught, of the bank's ${n(totals.bank)}. Open one to see it as it prints.`}
      next={{ href: "/setup/question-bank", label: "Question bank" }}
      details={{ href: "/setup/question-bank", label: "The bank by skill and level" }}
    >
      {q.error ? (
        <p role="alert" className="text-[length:var(--text-label)]">
          {q.error}
        </p>
      ) : null}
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
      {scope.classes ? (
        <Section title={`What is in the bank${gradeWords ? ` for ${gradeWords}` : ""}`} count={n(mineGrid.reduce((a, r) => a + r.n, 0))} why="Only skills taught are counted here; Curriculum counts every skill of the grade, taught or not.">
          {/* Curriculum counts every skill of a grade, taught or not, so the two totals differ (goals/ux8c-one-word.yaml) */}
          <div className="overflow-x-auto">
            <table className="grid" aria-label={`${gradeWords || "Every grade"}: questions by skill`}>
              <thead>
                <tr>
                  <th>Skill</th>
                  <th>Kinds of question</th>
                  <th className="num">Questions</th>
                </tr>
              </thead>
              <tbody>
                {mineGrid.map((r) => (
                  <tr key={r.code} aria-current={r.code === q.set ? "true" : undefined}>
                    <td className="min-w-44">
                      <Link href={link({ set: r.code, difficulty: undefined, fmt: undefined })} className={r.code === q.set ? "font-semibold" : undefined}>{r.name}</Link>
                    </td>
                    <td className="text-[var(--ink-muted)]">{r.fmts.map((f) => kindWords(words, f)).join(" · ")}</td>
                    <td className="num">{n(r.n)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ) : null}
      {stock ? (
        <Section title="What is in the bank" count={`${n(totals.active)} ready · ${n(totals.retired)} removed`} why={<>Each paper is drawn from one cell: a skill set at one level. <Tip term="skill set">A group of skills taught together, at four levels.</Tip></>} aside={<Link href="/children/assessments">See a real paper</Link>}>
          <div className="overflow-x-auto">
            <table className="grid" aria-label="Questions by skill set and level">
              <thead>
                <tr>
                  <th>Skill set</th>
                  <th>Grade</th>
                  <th>Kinds of question</th>
                  {order.map((d) => (
                    <th key={d} className="num">
                      {d}
                    </th>
                  ))}
                  <th className="num">All</th>
                </tr>
              </thead>
              <tbody>
                {grid.map((r) => (
                  <tr key={r.code} aria-current={r.code === q.set ? "true" : undefined}>
                    <td className="min-w-56">
                      <Link href={link({ set: r.code, difficulty: undefined, fmt: undefined })} className={r.code === q.set ? "font-semibold" : undefined}>{r.name}</Link>
                    </td>
                    <td className="whitespace-nowrap">{g.name(r.band)}</td>
                    <td className="min-w-44 text-[var(--ink-muted)]">{r.fmts.map((f) => kindWords(words, f)).join(" · ")}</td>
                    {order.map((d) => {
                      const on = r.code === q.set && d === q.difficulty;
                      return (
                        <td key={d} className="num">
                          <Link href={link({ set: r.code, difficulty: d, fmt: undefined })} aria-label={`${r.name}, ${d}: ${r.counts[d] ?? 0} questions`} className={on ? "font-semibold" : undefined}>
                            {n(r.counts[d] ?? 0)}
                          </Link>
                        </td>
                      );
                    })}
                    <td className="num">{n(order.reduce((a, d) => a + (r.counts[d] ?? 0), 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ) : null}

      <Section
        id="questions"
        label="Questions"
        title={`${chosen ? `${chosen.name}${q.difficulty ? ` · ${q.difficulty}` : ""}` : gradeWords ? `${gradeWords}'s questions` : "Every question"}${find ? `, with “${find}”` : ""}`}
        aside={<span className="fact">{total ? `${n((page - 1) * PER_PAGE + 1)}–${n(Math.min(page * PER_PAGE, total))} of ${n(total)}` : "none"}</span>}
      >
        {/* a question found by its words, within the choices already made: they ride along as hidden fields */}
        <form role="search" aria-label="Find a question" action="/library#questions" className="mb-[var(--space-3)] flex flex-wrap items-end gap-[var(--space-2)]">
          {(["set", "difficulty", "fmt", "status", "grade"] as const).map((k) => (q[k] ? <input key={k} type="hidden" name={k} value={q[k]} /> : null))}
          <label className="field min-w-64 flex-1">
            <span className="label">Words or numbers in the question</span>
            <input className="input" type="search" name="find" defaultValue={find ?? ""} maxLength={80} />
          </label>
          <button className="btn" type="submit">
            Find
          </button>
        </form>
        {mine.length ? (
          <div className="mb-[var(--space-2)] flex flex-wrap gap-[var(--space-2)]">
            {chip("grade", undefined, mine.map((b) => g.name(b)).join(" and "))}
            {chip("grade", "all", "Every grade")}
          </div>
        ) : null}
        <div className="mb-[var(--space-2)] flex flex-wrap gap-[var(--space-2)]">
          {chip("difficulty", undefined, "Any level")}
          {order.map((d) => chip("difficulty", d, d))}
        </div>
        <div className="mb-[var(--space-2)] flex flex-wrap gap-[var(--space-2)]">
          {chip("fmt", undefined, "Any kind")}
          {kinds
            .map((f) => [f, kindWords(words, f)])
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([f, w]) => chip("fmt", f, w))}
        </div>
        <div className="mb-[var(--space-3)] flex flex-wrap items-center gap-[var(--space-2)]">
          {chip("status", undefined, "Ready to print")}
          {chip("status", "retired", "Removed")}
          {q.set || q.difficulty || q.fmt || q.status || find ? (
            <Link href="/library#questions" className="inline-flex min-h-[var(--tap)] items-center">
              Clear all choices
            </Link>
          ) : null}
        </div>

        {rows.length === 0 ? (
          <p className="note">No questions match these choices. Try other words, or another level or kind.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="grid" aria-label="The questions">
              <thead>
                <tr>
                  <th>Question</th>
                  <th>Answer</th>
                  <th>Kind</th>
                  <th>Worksheets</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((it) => (
                  <tr key={it.item_key}>
                    <td className="min-w-60 max-w-md">
                      <Link href={`/setup/question-bank/${it.item_key}`} className="block text-[var(--ink)]">
                        <Question it={it} />
                      </Link>
                      {caption(it) ? <span className="note mt-[var(--space-1)] block">{caption(it)}</span> : null}
                    </td>
                    <td>
                      <Answers it={it} />
                    </td>
                    <td className="min-w-28">{kindWords(words, it.fmt)}</td>
                    <td>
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
    </Screen>
    </>
  );
}

function Chip({ href, on, label }: { href: string; on: boolean; label: string }) {
  return (
    <Link href={href} className={`chip ${on ? "on" : ""}`}>
      {label}
    </Link>
  );
}
