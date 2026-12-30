import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { EmptyState } from "@/components/empty-state";
import { GradeChip } from "@/components/grade-chip";
import { grades as schoolGrades } from "@/lib/queries";
import { gradesWithObjectives, mapSubjects, objectiveDetail, subjectMap, type Chain, type UnitLine } from "@/lib/curriculum-map";
import { treeAt } from "@/app/(app)/setup/curriculum/tree-path";
import { requireStaff } from "@/lib/auth";
import { figure } from "@/lib/figures";
import { objectiveOf } from "@/lib/teaching";
import { ObjectiveDetailColumn, ObjectiveEditColumn } from "./objective-detail";
import { GradeReadout } from "./grade-readout";
import { Tip } from "@/components/tip";

type Q = Record<string, string | undefined>;
const HERE = "/setup/curriculum";

// The curriculum map (Nimish, 12-13 Dec 2026): one screen that follows a subject down its chain, grade → unit → objective → its Cambridge
// lines, lesson and questions, and shows where the chain breaks. No long table (his rule): a grid of a few grades, then columns side by side,
// each scrolling on its own (Finder's column view): the units of the grade, the objectives of the unit, then the one objective end to end.
// The address carries the path (s, g, u, lo, gap), so a link or Back lands on the same place. The tree (the old view) stays at its own
// addresses (grade=, subject=, unit=, open=), for every subject whose chain is not built yet and for editing an objective in its panel.

const STEPS = [
  ["cambridge", "Cambridge", "Objectives that meet or partly meet a line of the Cambridge framework. \"Goes beyond\" is shown on the objective but not counted here."],
  ["lesson", "Lesson", "Objectives with at least one live lesson an educator can teach from."],
  ["questions", "Questions", "Objectives with enough questions to test them: the set number of active questions at every level."],
  ["assessed", "Assessed", "Objectives a child's checked answer has reached. It grows by itself as papers are checked; nothing to do here."],
] as const;
/** What the columns that are not steps mean: one sentence each, shown behind the ⓘ in the header (Nimish, 19 Dec 2026). */
const TIPS = {
  objectives: "The grade's taught objectives in this subject. School events and projects are left out. Every other column counts out of this number, except Units signed.",
  unit: "Objectives placed in a unit, the ordered block a class is taught in. An objective in no unit is never planned into a week.",
  whole: "Objectives that have everything: in a unit, a Cambridge line, a live lesson and enough questions. This is the number to grow.",
  signed: "Counts units, not objectives. A unit is signed when the subject's signer has read its objectives and their order at the Studio's gate.",
};
/** What a missing step is called: the filters above the units say it in these words. */
const MISSING: Record<"cambridge" | "lesson" | "questions", string> = { cambridge: "No Cambridge link", lesson: "No lesson", questions: "Short of questions" };

const GAPS: Record<string, { label: string; keep: (u: UnitLine) => boolean }> = {
  questions: { label: MISSING.questions, keep: (u) => u.questions < u.objectives },
  lesson: { label: MISSING.lesson, keep: (u) => u.lesson < u.objectives },
  cambridge: { label: MISSING.cambridge, keep: (u) => u.cambridge < u.objectives },
};

const share = (n: number, of: number) => (of ? n / of : 0);
/** Green from 80%, amber from 50%, red under: the one threshold of the map (as the fee bars, frontend rules). */
const stateOf = (n: number, of: number) => (of === 0 ? "quiet" : share(n, of) >= 0.8 ? "ok" : share(n, of) >= 0.5 ? "wait" : "late");
const say = (n: number) => n.toLocaleString("en-IN");

/** A column header: centred words with an ⓘ that says what the column counts (Nimish, 19 Dec 2026: "eye icons ... centre aligned"). */
function Head({ words, tip }: { words: string; tip: string }) {
  return (
    <th scope="col" className="c px-[var(--space-1)]!">
      {words}
      <Tip term={words}>{tip}</Tip>
    </th>
  );
}

/** A step counted: the number, of how many, and a bar in the step's state. */
function Count({ n, of, what }: { n: number; of: number; what: string }) {
  return (
    <span className="b-cmap-count" data-state={stateOf(n, of)} data-n={n} data-of={of}>
      <span>
        <b>{say(n)}</b>
        <span className="b-cmap-of">/{say(of)}</span>
      </span>
      <span className="b-cmap-bar" role="img" aria-label={`${say(n)} of ${say(of)} ${what}`}>
        <i style={{ "--share": share(n, of) } as React.CSSProperties} />
      </span>
    </span>
  );
}

export async function ChainMap({ q }: { q: Q }) {
  const [subjects, names, listed] = await Promise.all([mapSubjects(), schoolGrades(), gradesWithObjectives()]);
  if (!subjects.length)
    return (
      <Screen stage="" title="Curriculum" purpose="Follow a subject from grade to unit to objective, lesson and questions, and see where it breaks.">
        <EmptyState next={{ href: "/setup/curriculum/studio", label: "Open the Studio" }}>No subject has its units yet. Build one in the Studio.</EmptyState>
        <TreeLinks grades={names.list.filter((g) => listed.includes(g.code))} />
      </Screen>
    );
  const subject = subjects.find((s) => s.code === q.s) ?? subjects[0];
  const map = await subjectMap(subject.code);
  const grade = map.grades.find((g) => g.grade === q.g) ?? map.grades.find((g) => g.units > 0) ?? map.grades[0];
  const allUnits = grade ? map.unitLines(grade.grade) : [];
  const gap = q.gap && GAPS[q.gap] ? q.gap : undefined;
  const units = gap ? allUnits.filter(GAPS[gap].keep) : allUnits;
  const unit = units.find((u) => u.code === q.u) ?? units[0];
  const objectives = unit ? map.objectiveLines(unit.code) : [];
  const lo = objectives.find((o) => o.code === q.lo) ?? objectives[0];
  const [detail, page] = lo ? await Promise.all([objectiveDetail(lo.code), requireStaff().then((me) => objectiveOf(me, lo.code))]) : [null, null];
  const editing = !!lo && q.open === `objective:${lo.code}`;

  const at = (p: { s?: string; g?: string; u?: string; lo?: string; gap?: string }) => {
    const s = new URLSearchParams(Object.entries({ s: subject.code === subjects[0].code ? undefined : subject.code, ...p }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return s.size ? `${HERE}?${s}` : HERE;
  };
  const gName = (g: string) => names.name(g);

  return (
    <Screen
      stage=""
      title="Curriculum"
      purpose="Follow a subject from grade to unit to objective, its lesson and questions. Each number counts objectives that have that step; the lines under the grades say what is missing and what to do."
      action={
        subjects.length > 1 ? (
          <div className="b-seg" data-segments role="group" aria-label="Subject">
            {subjects.map((s) => (
              <Link key={s.code} href={at({ s: s.code })} aria-current={s.code === subject.code ? "true" : undefined}>
                {s.name}
              </Link>
            ))}
          </div>
        ) : undefined
      }
    >
      <div data-block="CurriculumMap" data-subject={subject.code}>
        <section aria-label="Grades" className="b-cmap-grades">
          <h2 className="b-cmap-h">
            {subject.name}, grade by grade <span className="b-cmap-why">Each step counted per taught objective; school events are left out.</span>
          </h2>
          <p className="b-cmap-how" data-how>
            <b>Click a grade, or any number in its row,</b> to open that grade below. Then pick a unit, then an objective, to see its Cambridge lines, lesson and questions.
          </p>
          {/* on a phone each grade is a card, two steps to a line (`list`): as a laptop's table it was cut after its third column with no sign that it scrolled */}
          <div className="data-table" tabIndex={0}>
          <table className="grid list b-cmap-grid">
            <thead>
              <tr>
                <th scope="col">Grade</th>
                <Head words="Objectives" tip={TIPS.objectives} />
                <Head words="In a unit" tip={TIPS.unit} />
                {STEPS.map(([k, w, long]) => (
                  <Head key={k} words={w} tip={long} />
                ))}
                <Head words="Ready to teach" tip={TIPS.whole} />
                <Head words="Units signed" tip={TIPS.signed} />
              </tr>
            </thead>
            <tbody>
              {map.grades.map((g) => {
                const on = g.grade === grade?.grade;
                // every cell opens the grade below; a step with a gap opens it with that gap's filter on
                const cell = (gap?: string) => `${at({ g: g.grade, gap })}#units`;
                const Cell = ({ step, gap, label, children }: { step?: string; gap?: string; label: string; children: React.ReactNode }) => (
                  <td className="c" data-step={step} data-label={label}>
                    <Link href={cell(gap)} className="b-cmap-cell" aria-current={on ? "true" : undefined}>
                      {children}
                    </Link>
                  </td>
                );
                return (
                  <tr key={g.grade} aria-selected={on || undefined} data-grade-row={g.grade}>
                    <td>
                      <Link href={cell()} className="b-cmap-cell" aria-current={on ? "true" : undefined} data-open-grade={g.grade}>
                        <GradeChip grade={g.grade} label={gName(g.grade)} />
                        <span className="b-cmap-go" aria-hidden="true">
                          {on ? "Open" : "›"}
                        </span>
                      </Link>
                    </td>
                    <Cell label="Objectives"><span {...figure("objectives.taught", g.objectives, `${subject.code}-${g.grade}`)}>{say(g.objectives)}</span></Cell>
                    <Cell step="unit" label="In a unit">
                      <Count n={g.inUnit} of={g.objectives} what="in a unit" />
                    </Cell>
                    {STEPS.map(([k, w]) => (
                      <Cell key={k} step={k} label={w} gap={k in GAPS && (g as Chain)[k] < g.objectives ? k : undefined}>
                        <Count n={(g as Chain)[k]} of={g.objectives} what={w.toLowerCase()} />
                      </Cell>
                    ))}
                    <Cell step="whole" label="Ready to teach">
                      <Count n={g.whole} of={g.objectives} what="with the whole chain" />
                    </Cell>
                    <Cell step="signed" label="Units signed">
                      <Count n={g.signed} of={g.units} what="units signed" />
                    </Cell>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          {grade ? <GradeReadout g={grade} name={gName(grade.grade)} subject={subject.name} gapAt={(k) => `${at({ g: grade.grade, gap: k })}#units`} /> : null}
        </section>

        {grade ? (
          <>
          <h2 className="b-cmap-h" id="units">
            {gName(grade.grade)} {subject.name} <span className="b-cmap-why">Pick a unit to see its objectives, then an objective to see its Cambridge lines, lesson and questions.</span>
          </h2>
          <div className="b-cmap-finder" aria-label={`${gName(grade.grade)} ${subject.name}`}>
            <section className="b-cmap-col" aria-label="Units">
              <div className="b-cmap-colh">
                <b>Units</b> <span className="b-cmap-n">{allUnits.length}</span>
              </div>
              <div className="b-cmap-gaps" role="group" aria-label="Show units">
                <Link href={at({ g: grade.grade })} aria-current={!gap ? "true" : undefined}>
                  All <b>{allUnits.length}</b>
                </Link>
                {Object.entries(GAPS).map(([k, v]) => (
                  <Link key={k} href={at({ g: grade.grade, gap: k })} aria-current={gap === k ? "true" : undefined} data-gap={k}>
                    {v.label} <b>{allUnits.filter(v.keep).length}</b>
                  </Link>
                ))}
              </div>
              {units.length ? (
                <ol className="b-cmap-list" data-picked={unit ? "" : undefined}>
                  {units.map((u) => (
                    <li key={u.code}>
                      <Link href={at({ g: grade.grade, u: u.code, gap })} aria-current={u.code === unit?.code ? "true" : undefined} data-unit={u.code} scroll={false}>
                        <span className="b-cmap-ord">{u.ord}</span>
                        <span className="b-cmap-t">
                          {u.title}
                          <span className="b-cmap-sub">
                            {u.objectives} {u.objectives === 1 ? "objective" : "objectives"}
                            {u.signed ? " · signed" : ""}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="b-cmap-empty">No unit has this gap.</p>
              )}
            </section>

            <section className="b-cmap-col" aria-label="Objectives">
              <div className="b-cmap-colh">
                <b>Objectives</b> <span className="b-cmap-n">{objectives.length}</span>
                {unit ? <span className="b-cmap-of-unit">in {unit.title}</span> : null}
              </div>
              <ol className="b-cmap-list b-cmap-los" data-picked={lo ? "" : undefined}>
                {objectives.map((o) => (
                  <li key={o.code}>
                    <Link href={at({ g: grade.grade, u: unit?.code, lo: o.code, gap })} aria-current={o.code === lo?.code ? "true" : undefined} data-objective={o.code} scroll={false}>
                      <span className="b-cmap-ord">{o.ord}</span>
                      <span className="b-cmap-t">{o.title}</span>
                    </Link>
                  </li>
                ))}
              </ol>
            </section>

            <section className="b-cmap-col b-cmap-detail" aria-label="Objective">
              {detail && lo && editing ? (
                <ObjectiveEditColumn code={lo.code} done={at({ g: grade.grade, u: unit?.code, lo: lo.code, gap })} />
              ) : detail && lo ? (
                <ObjectiveDetailColumn d={detail} lo={lo} activities={page?.activities ?? []} edit={`${at({ g: grade.grade, u: unit?.code, lo: lo.code, gap })}&open=objective:${encodeURIComponent(lo.code)}`} grade={grade.grade} />
              ) : (
                <p className="b-cmap-empty">Pick an objective.</p>
              )}
            </section>
          </div>
          </>
        ) : null}

        <TreeLinks grades={names.list.filter((g) => listed.includes(g.code))} />
      </div>
    </Screen>
  );
}

/** The tree (every subject, every objective, its edit panel), one link a grade: where a subject whose chain is not built is read. */
function TreeLinks({ grades }: { grades: { code: string; name: string }[] }) {
  return (
    <nav className="b-cmap-foot" aria-label="Every objective as a list">
      <span>Other subjects, and every objective as a list to read or edit:</span>
      {grades.map((g) => (
        <Link key={g.code} href={treeAt({ grade: g.code })} data-grade-tab={g.code}>
          {g.name}
        </Link>
      ))}
    </nav>
  );
}

