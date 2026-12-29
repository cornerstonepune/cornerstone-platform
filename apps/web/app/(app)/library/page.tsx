import Link from "@/components/link";
import { Answers, kindWords, Question } from "@/components/question";
import { questionKinds } from "@/lib/question-types";
import { CurriculumTabs } from "@/components/curriculum-tabs";
import { Screen } from "@/components/app-frame";
import { FilterBar } from "@/components/filter-bar";
import { Section } from "@/components/section";
import { levels } from "@/lib/levels";
import { bankGridKept, itemCount, items, type BankRow } from "@/lib/queries-bank";
import { deadline } from "@/lib/deadline";
import { openProposals, Proposals } from "./proposals";
import { requireStaff } from "@/lib/auth";
import { gradesOf, ownClasses, scopeOf } from "@/lib/scope";
import { gradeOf, grades } from "@/lib/queries";
import { needRight } from "@/lib/rights";
import { GradeChip } from "@/components/grade-chip";
import { SubjectTag } from "@/components/subject-tag";
import { subjectLook, subjectLooks } from "@/lib/subject-looks";
import { subjectLabels } from "@/lib/timetable-grid";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// A skill's level can hold two thousand questions made from one rule, so the list shows the newest of a choice and says how many there
// are; the choices above narrow it (Nimish, 17 Dec 2026: "what do you expect someone to go and start looking at 30,000 odd questions?").
const SHOWN = 200;
const n = (x: number) => x.toLocaleString("en-IN");

// The question bank as a teacher looks for a question (Nimish, 17 Dec 2026): Grade, then Subject, then Topic, then Skill, then Level, each a
// choice with its count, narrowing as the one before it is chosen; it opens on the person's own grade. Until a skill is chosen the table is
// the skills, each level's count a link to its questions; a skill chosen (or words typed) lists its questions. Only questions ready to print
// are here, of every skill (taught is a log, never a gate: Nimish, 17 Dec 2026); no codes, no pages of eight.
export default async function LibraryPage({ searchParams }: Props) {
  await needRight("assessments");
  const me = await requireStaff();
  const q = await searchParams;
  // the engine's proposals are read beside the bank's own reads, never after them
  const proposalsRead = openProposals();
  const find = q.find?.trim().slice(0, 80) || undefined;
  const scope = scopeOf(me);
  const [mine, g, grid, { order }, { words }, labels, looks] = await deadline(
    Promise.all([gradesOf(ownClasses(me)), grades(), bankGridKept(), levels(), questionKinds(), subjectLabels(), subjectLooks()]),
  );
  type D = (typeof order)[number];

  // the grade: one named in the address, every grade ("all"), else the person's own (the coordinator's: every grade)
  const bandsHeld = [...new Set(grid.flatMap((r) => order.map((d) => gradeOf(r, d))))].sort((a, b) => g.ord(a) - g.ord(b));
  const shown = q.grade === "all" ? [] : q.grade && bandsHeld.includes(q.grade) ? [q.grade] : mine;
  const atGrade = (r: BankRow): D[] => order.filter((d) => !shown.length || shown.includes(gradeOf(r, d)));
  const sum = (rs: readonly BankRow[], only?: D) => rs.reduce((a, r) => a + atGrade(r).filter((d) => !only || d === only).reduce((b, d) => b + (r.counts[d] ?? 0), 0), 0);

  // each choice narrows the next: the subjects of the grade, the topics of the subject, the skills of the topic
  const ofGrade = grid.filter((r) => sum([r]) > 0);
  const subjects = [...new Set(ofGrade.map((r) => r.subject ?? ""))].filter(Boolean);
  const subject = subjects.includes(q.subject ?? "") ? q.subject : undefined;
  const ofSubject = ofGrade.filter((r) => !subject || r.subject === subject);
  const topics = [...new Map(ofSubject.filter((r) => r.topic_code).map((r) => [r.topic_code as string, r.topic_name ?? (r.topic_code as string)])).entries()];
  const topic = topics.some(([c]) => c === q.topic) ? q.topic : undefined;
  const ofTopic = ofSubject.filter((r) => !topic || r.topic_code === topic);
  // a skill named in the address stands whatever else is chosen (a link from a skill, a paper or an old bookmark)
  const chosen = grid.find((r) => r.code === q.set);
  const ofSkill = chosen ? [chosen] : ofTopic;
  const level = order.find((d) => d === q.difficulty);

  // the questions, once a skill is chosen or words are typed (a kind still narrows when an old address names one)
  const listing = Boolean(chosen || find || q.fmt);
  const filter = { topic, set: chosen?.code, difficulty: level, fmt: q.fmt || undefined, find, scope, grades: shown };
  const [total, rows] = listing ? await deadline(Promise.all([itemCount(filter), items(filter, SHOWN, 0)])) : [0, []];

  const gradeWords = shown.length ? shown.map((b) => g.name(b)).join(" and ") : "Every grade";
  const link = (changes: Record<string, string | undefined>) => {
    const merged: Record<string, string | undefined> = { ...q, page: undefined, ...changes };
    const s = new URLSearchParams(Object.entries(merged).filter((e): e is [string, string] => !!e[1])).toString();
    return `/library${s ? `?${s}` : ""}#questions`;
  };
  const subjectName = (c: string | null) => (c ? (labels.get(c) ?? c) : "");
  const where = [gradeWords, subject ? subjectName(subject) : null, topic ? topics.find(([c]) => c === topic)?.[1] : null, chosen?.name, level].filter(Boolean).join(" · ");
  // an answer that is one number reads as a number, right-aligned under its heading
  const oneNumber = (it: (typeof rows)[number]) => it.responses.length === 1 && !it.responses[0].label && it.responses[0].answer !== null && /^[\d,.\-−]+$/.test(String(it.responses[0].answer)) && !it.responses[0].tolerance;

  const proposals = await proposalsRead;
  return (
    <>
      <CurriculumTabs counts={false} />
      <Screen
        stage=""
        title="Question bank"
        purpose="Every question ready to print, by grade, subject, topic, skill and level. Open one to see it as it prints."
        details={{ href: "/setup/question-bank", label: "The bank by skill and level" }}
        action={proposals?.length ? <Link href="/library?proposals=1#proposals" className="btn secondary" data-proposals-link>Decide {proposals.length} {proposals.length === 1 ? "proposal" : "proposals"} from children&rsquo;s answers</Link> : undefined}
      >
        {q.error ? (
          <p role="alert" className="text-[length:var(--text-label)]">
            {q.error}
          </p>
        ) : null}
        <Section id="questions" label="Questions" title={`${where === "Every grade" ? "By skill and level" : where}${find ? `, with “${find}”` : ""}`} aside={<span className="fact">{listing ? `${n(total)} questions` : `${n(sum(ofSkill, level))} questions`}</span>}>
          {/* the choices are one filter row over the one table (P6): the level as tags with counts, grade, subject, topic and skill as dropdowns */}
          <FilterBar
            action="/library"
            wrap
            shown={4}
            keep={{ fmt: q.fmt }}
            segments={{
              name: "difficulty",
              label: "Level",
              all: { value: "", label: "Any level", count: sum(ofSkill) },
              options: order.map((d) => ({ value: d, label: d, count: sum(ofSkill, d) })),
              value: level,
            }}
            filters={[
              {
                name: "grade",
                label: "Grade",
                all: mine.length ? mine.map((b) => g.name(b)).join(" and ") : "Every grade",
                options: [...(mine.length ? [["all", "Every grade"] as const] : []), ...bandsHeld.filter((b) => !(mine.length === 1 && mine[0] === b)).map((b) => [b, g.name(b)] as const)],
                value: q.grade,
                starting: !q.grade,
              },
              { name: "subject", label: "Subject", all: "Every subject", options: subjects.map((c) => [c, `${subjectName(c)} (${n(sum(ofGrade.filter((r) => r.subject === c)))})`] as const), value: subject },
              { name: "topic", label: "Topic", all: "Every topic", options: topics.map(([c, name]) => [c, `${name} (${n(sum(ofSubject.filter((r) => r.topic_code === c)))})`] as const), value: topic },
              { name: "set", label: "Skill", all: "Every skill", options: ofTopic.map((r) => [r.code, `${r.name} (${n(sum([r]))})`] as const), value: chosen?.code },
            ]}
            search={{ name: "find", value: find, placeholder: "Words or numbers", label: "Words or numbers in the question" }}
          />
          {!listing ? (
            ofSkill.length === 0 ? (
              <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]">No questions for these choices yet.</p>
            ) : (
              <div className="data-table" tabIndex={0}>
                <table className="grid list steady" aria-label="Questions by skill and level">
                  <thead>
                    <tr>
                      <th className="w-28">Grade</th>
                      <th className="w-40">Subject</th>
                      <th className="w-56">Topic</th>
                      <th>Skill</th>
                      {order.map((d) => (
                        <th key={d} className="num w-24">
                          {d}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ofSkill.map((r) => (
                      <tr key={r.code}>
                        <td className="whitespace-nowrap" data-label="Grade"><GradeChip grade={r.band} label={g.name(r.band)} /></td>
                        <td data-label="Subject"><SubjectTag look={subjectLook(looks, r.subject)} words={subjectName(r.subject)} /></td>
                        <td data-label="Topic">{r.topic_name ?? ""}</td>
                        <td className="min-w-44" data-label="Skill">
                          <Link href={link({ set: r.code, topic: r.topic_code ?? undefined })}>{r.name}</Link>
                        </td>
                        {order.map((d) => {
                          const c = atGrade(r).includes(d) ? (r.counts[d] ?? 0) : 0;
                          return (
                            <td key={d} className="num" data-label={d}>
                              {/* a count opens those questions: a skill at one level is what a paper is drawn from */}
                              {c ? (
                                <Link href={link({ set: r.code, topic: r.topic_code ?? undefined, difficulty: d })} aria-label={`${r.name}, ${d}: ${c} questions`}>
                                  {n(c)}
                                </Link>
                              ) : (
                                <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">0</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : rows.length === 0 ? (
            <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]">No questions match these choices. Try other words, or another level.</p>
          ) : (
            <>
              {total > rows.length ? (
                <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]">
                  The newest {n(rows.length)} of {n(total)}. Choose a level, or type words or numbers, to narrow it.
                </p>
              ) : null}
              <div className="data-table" tabIndex={0}>
                <table className="grid list steady" aria-label="The questions">
                  <thead>
                    <tr>
                      <th>Question</th>
                      <th className={rows.every(oneNumber) ? "num w-32" : "num w-96"}>Answer</th>
                      <th className="w-24">Level</th>
                      <th className="w-48">Skill</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((it) => (
                      <tr key={it.item_key}>
                        <td className="min-w-60" data-label="Question">
                          <div>
                            <div>
                              <Link href={`/setup/question-bank/${it.item_key}`} className="block text-[var(--ink)]">
                                <Question it={it} />
                              </Link>
                            </div>
                            {/* the question's kind, a small label under it (a column sum, a number wall) */}
                            <div className="mt-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]" data-kind>{kindWords(words, it.fmt)}</div>
                          </div>
                        </td>
                        {oneNumber(it) ? (
                          <td className="num" data-label="Answer">{it.responses[0].answer}</td>
                        ) : (
                          <td className="num" data-label="Answer">
                            <div className="whitespace-normal">
                              <Answers it={it} />
                            </div>
                          </td>
                        )}
                        <td data-label="Level">{it.difficulty}</td>
                        <td data-label="Skill">
                          <div>
                            <div>{it.skill_set_name}</div>
                            {it.topic_name ? <div className="text-[length:var(--text-label)] text-[var(--ink-muted)]">{it.topic_name}</div> : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Section>
        <Proposals all={proposals} open={q.proposals === "1"} />
      </Screen>
    </>
  );
}
