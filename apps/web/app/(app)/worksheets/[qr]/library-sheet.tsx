import { notFound } from "next/navigation";
import Link from "@/components/link";
import { Answers, kindWords, Question } from "@/components/question";
import { questionKinds } from "@/lib/question-types";
import { Body, Notice, PageHeader, Panel } from "@/components/parts";
import { deadline } from "@/lib/deadline";
import { requireStaff } from "@/lib/auth";
import { workScope } from "@/lib/reach";
import { rollNames, grades, type RollChild } from "@/lib/queries";
import { worksheetCases } from "@/lib/queries-taxonomy";
import { libraryWorksheet, worksheetItems } from "@/lib/queries-worksheets";
import { kindsInWords } from "@/lib/worksheet-kinds";
import { dateWords } from "@/lib/week";

export const LIBRARY_CODE = /^[RMX]\d{1,2}-[A-Z]\d{2,3}$/;
/** A library worksheet as a person says it: its number among its skill's at its level, "sheet 3" for R22-H03. */
export const sheetWords = (code: string) => `sheet ${Number(code.split("-").pop()!.slice(1))}`;


// One worksheet from the library: what it practises, its twelve questions as the child meets them
// with their answers, and the printed paper one press away.
export async function LibraryWorksheetPage({ code }: { code: string }) {
  const me = await requireStaff();
  const [w, questions, cases, kids, g, { words }] = await deadline(
    Promise.all([libraryWorksheet(code), worksheetItems(code), worksheetCases(code), rollNames(me.email, await workScope(me)), grades(), questionKinds()]),
  );
  if (!w) notFound();
  const kinds = questions.reduce<Record<string, number>>((a, q) => ({ ...a, [q.fmt]: (a[q.fmt] ?? 0) + 1 }), {});

  return (
    <>
      <PageHeader
        stage={`Curriculum · Worksheets · ${g.name(w.band)}`}
        title={`${w.skill} · ${w.difficulty} · ${sheetWords(w.code)}`}
        sub="One worksheet of the library, with its questions and answers."
        lead={`Worksheet ${w.code}. ${w.outcome}`}
      />
      <Body>
        {w.retired_at ? (
          <Notice tone="terracotta">
            Retired on {dateWords(w.retired_at)}: a question on it left the bank, and a new worksheet replaced it. It is
            kept so a paper already printed from it still matches its answers.
          </Notice>
        ) : null}
        <div className="mb-5 flex flex-wrap items-center gap-3">
          {w.skill_live ? (
            <>
              <Link href={`/setup/skill-sets/${w.skill_set_code}?level=${w.difficulty}#worksheets`} className="chip">
                ← {w.skill} · {w.difficulty}
              </Link>
              <Link href={`/setup/skill-sets/${w.skill_set_code}`} className="chip">
                All worksheets
              </Link>
            </>
          ) : (
            <span className="chip">Made for a skill set since replaced: its questions now sit on today&rsquo;s skills</span>
          )}
          {/* To look at, not to hand out: every copy of it carries the same code, and no row says whose it is. */}
          <a href={`/api/worksheet/${w.code}`} className="chip" target="_blank" rel="noopener">
            See the worksheet
          </a>
        </div>

        {w.retired_at ? null : <PrintFor code={w.code} kids={kids} />}

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Panel title="Its questions, as the child meets them" aside={`${questions.length} questions`}>
            <div className="overflow-x-auto">
              <table className="grid" aria-label="Questions and answers">
                <thead>
                  <tr>
                    <th className="num">#</th>
                    <th>Question</th>
                    <th>Answer</th>
                    <th>Kind</th>
                  </tr>
                </thead>
                <tbody>
                  {questions.map((it, i) => (
                    <tr key={it.item_key}>
                      <td className="num align-top">{i + 1}</td>
                      <td className="min-w-56">
                        <Link href={`/setup/question-bank/${it.item_key}`} className="text-basalt no-underline">
                          <Question it={it} />
                        </Link>
                      </td>
                      <td className="align-top">
                        <Answers it={it} />
                      </td>
                      <td className="align-top text-label whitespace-nowrap text-basalt/70">
                        {kindWords(words, it.fmt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel title="About it">
            <dl className="grid gap-3 text-label">
              <div>
                <dt className="label mb-[var(--space-0)]">Skill</dt>
                <dd>
                  <Link href={`/setup/skill-sets/${w.skill_set_code}`}>{w.outcome}</Link>
                </dd>
              </div>
              <div>
                <dt className="label mb-[var(--space-0)]">Level</dt>
                <dd>
                  {w.difficulty}
                  {w.level_words ? <span className="note block">{w.level_words}</span> : null}
                </dd>
              </div>
              <div>
                <dt className="label mb-[var(--space-0)]">Kinds of question</dt>
                <dd>{kindsInWords(kinds, words)}</dd>
              </div>
              <div>
                <dt className="label mb-[var(--space-0)]">Taxonomy cases</dt>
                <dd>
                  {cases.length === 0 ? (
                    <span className="note">None: this skill sits outside the addition and subtraction taxonomy.</span>
                  ) : (
                    <ul aria-label="Taxonomy cases on this worksheet" className="grid gap-1">
                      {cases.map((c) => (
                        <li key={c.code}>
                          <Link href={`/worksheets/taxonomy?ch=${c.section.split(".")[0]}`} className="tabular-nums">
                            {c.code}
                          </Link>{" "}
                          {c.label} <span className="text-basalt/62">· {c.n} of the questions</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </dd>
              </div>
              <div>
                <dt className="label mb-[var(--space-0)]">Made</dt>
                <dd>{dateWords(w.created_at)}, from the bank&rsquo;s own checked questions</dd>
              </div>
            </dl>
          </Panel>
        </div>
      </Body>
    </>
  );
}

// Printing is for children, never for a pile: each ticked child gets a copy with its own code, recorded as theirs,
// so the scan of the class reads itself onto each child. The copy prints their name; the code carries none.
function PrintFor({ code, kids }: { code: string; kids: RollChild[] }) {
  const sections = [...new Set(kids.map((k) => k.section))];
  return (
    <Panel title="Print for children" aside="one copy each, each with its own code">
      <form method="post" action={`/api/worksheet/${code}/for`} target="_blank" className="grid gap-3">
        {sections.map((s) => (
          <fieldset key={s} className="flex flex-wrap gap-x-4 gap-y-1 text-[length:var(--text-label)]">
            <legend className="label mb-1">{s}</legend>
            {kids
              .filter((k) => k.section === s)
              .map((k) => (
                <label key={k.id} className="inline-flex items-center gap-1">
                  <input type="checkbox" name="child" value={k.id} /> {k.roll_no} · {k.first_name}
                </label>
              ))}
          </fieldset>
        ))}
        <button type="submit" className="btn justify-self-start">
          Print for the children ticked (PDF)
        </button>
      </form>
    </Panel>
  );
}
