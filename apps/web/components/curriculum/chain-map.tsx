import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { EmptyState } from "@/components/empty-state";
import { GradeChip } from "@/components/grade-chip";
import { grades as schoolGrades } from "@/lib/queries";
import { gradesWithObjectives, mapSubjects, objectiveDetail, subjectMap, type Chain, type ObjectiveLine, type UnitLine } from "@/lib/curriculum-map";
import { treeAt } from "@/app/(app)/setup/curriculum/tree-path";
import { ObjectiveDetailColumn } from "./objective-detail";

type Q = Record<string, string | undefined>;
const HERE = "/setup/curriculum";

// The curriculum map (Nimish, 12-13 Dec 2026): one screen that follows a subject down its chain, grade → unit → objective → its Cambridge
// lines, lesson and questions, and shows where the chain breaks. No long table (his rule): a grid of a few grades, then columns side by side,
// each scrolling on its own (Finder's column view): the units of the grade, the objectives of the unit, then the one objective end to end.
// The address carries the path (s, g, u, lo, gap), so a link or Back lands on the same place. The tree (the old view) stays at its own
// addresses (grade=, subject=, unit=, open=), for every subject whose chain is not built yet and for editing an objective in its panel.

const STEPS = [
  ["cambridge", "Cambridge", "Meets or partly meets a Cambridge statement"],
  ["lesson", "Lesson", "Has a live lesson"],
  ["questions", "Questions", "Enough active questions at every level"],
  ["assessed", "Assessed", "A child's answer has reached it"],
] as const;
type Step = (typeof STEPS)[number][0];
const GAPS: Record<string, { label: string; keep: (u: UnitLine) => boolean }> = {
  questions: { label: "Short of questions", keep: (u) => u.questions < u.objectives },
  lesson: { label: "No lesson", keep: (u) => u.lesson < u.objectives },
  cambridge: { label: "No Cambridge link", keep: (u) => u.cambridge < u.objectives },
};

const share = (n: number, of: number) => (of ? n / of : 0);
/** Green from 80%, amber from 50%, red under: the one threshold of the map (as the fee bars, frontend rules). */
const stateOf = (n: number, of: number) => (of === 0 ? "quiet" : share(n, of) >= 0.8 ? "ok" : share(n, of) >= 0.5 ? "wait" : "late");
const say = (n: number) => n.toLocaleString("en-IN");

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

/** What a step is called when it is done, and when it is missing: the same words as the filters above the units (Nimish, 17 Dec: no initials). */
const DONE: Record<Step, string> = { cambridge: "Cambridge link", lesson: "lesson", questions: "questions", assessed: "assessed" };
const MISSING: Record<Step, string> = { cambridge: "No Cambridge link", lesson: "No lesson", questions: "Short of questions", assessed: "Not assessed yet" };

/** The chain of a unit or an objective in plain words: one green line for the steps that are done, one tag per step still missing
 *  (amber when most objectives have it, red when few do). */
function Status({ of, has }: { of: number; has: Record<Step, number> }) {
  const done = STEPS.filter(([k]) => of > 0 && has[k] >= of).map(([k]) => DONE[k]);
  const missing = STEPS.filter(([k]) => !(of > 0 && has[k] >= of));
  const doneWords = done.join(", ");
  return (
    <span className="b-cmap-status" data-status>
      {done.length ? (
        <span data-state="ok" data-done>
          <span aria-hidden="true">✓ </span>
          {doneWords[0].toUpperCase() + doneWords.slice(1)}
        </span>
      ) : null}
      {missing.map(([k, , long]) => (
        <span key={k} data-state={stateOf(has[k], of)} data-missing={k} title={`${long}: ${has[k]} of ${of}`}>
          {MISSING[k]}
          {of > 1 && has[k] > 0 ? ` for ${of - has[k]} of ${of}` : ""}
        </span>
      ))}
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
  const detail = lo ? await objectiveDetail(lo.code) : null;

  const at = (p: { s?: string; g?: string; u?: string; lo?: string; gap?: string }) => {
    const s = new URLSearchParams(Object.entries({ s: subject.code === subjects[0].code ? undefined : subject.code, ...p }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return s.size ? `${HERE}?${s}` : HERE;
  };
  const gName = (g: string) => names.name(g);

  return (
    <Screen
      stage=""
      title="Curriculum"
      purpose="Follow a subject from grade to unit to objective, its lesson and questions. Red shows where it breaks; pick it to see why."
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
          {/* on a phone the grades grid scrolls in its own box (the kit .data-table), never the page: 856 px past a 390 px screen on live */}
          <div className="data-table" tabIndex={0}>
          <table className="grid b-cmap-grid">
            <thead>
              <tr>
                <th scope="col">Grade</th>
                <th scope="col" className="r">Objectives</th>
                <th scope="col" className="r" title="Placed in a unit">In a unit</th>
                {STEPS.map(([k, w, long]) => (
                  <th key={k} scope="col" className="r" title={long}>
                    {w}
                  </th>
                ))}
                <th scope="col" className="r" title="In a unit, Cambridge, a live lesson and enough questions">Everything</th>
                <th scope="col" className="r" title="Units signed by the subject's signer">Units signed</th>
              </tr>
            </thead>
            <tbody>
              {map.grades.map((g) => {
                const on = g.grade === grade?.grade;
                // every cell opens the grade below; a step with a gap opens it with that gap's filter on
                const cell = (gap?: string) => `${at({ g: g.grade, gap })}#units`;
                const Cell = ({ step, gap, children }: { step?: string; gap?: string; children: React.ReactNode }) => (
                  <td className="r" data-step={step}>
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
                    <Cell>{say(g.objectives)}</Cell>
                    <Cell step="unit">
                      <Count n={g.inUnit} of={g.objectives} what="in a unit" />
                    </Cell>
                    {STEPS.map(([k, w]) => (
                      <Cell key={k} step={k} gap={k in GAPS && (g as Chain)[k] < g.objectives ? k : undefined}>
                        <Count n={(g as Chain)[k]} of={g.objectives} what={w.toLowerCase()} />
                      </Cell>
                    ))}
                    <Cell step="whole">
                      <Count n={g.whole} of={g.objectives} what="with the whole chain" />
                    </Cell>
                    <Cell step="signed">
                      <Count n={g.signed} of={g.units} what="units signed" />
                    </Cell>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </section>

        {grade ? (
          <>
          <h2 className="b-cmap-h" id="units">
            {gName(grade.grade)} {subject.name} <span className="b-cmap-why">Pick a unit, then an objective. Each one says in words which step is done and which is still missing.</span>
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
                <ol className="b-cmap-list">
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
                          <Status of={u.objectives} has={u} />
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
              </div>
              <ol className="b-cmap-list">
                {objectives.map((o) => (
                  <li key={o.code}>
                    <Link href={at({ g: grade.grade, u: unit?.code, lo: o.code, gap })} aria-current={o.code === lo?.code ? "true" : undefined} data-objective={o.code} scroll={false}>
                      <span className="b-cmap-ord">{o.ord}</span>
                      <span className="b-cmap-t">
                        {o.title}
                        <Status of={1} has={flags(o)} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            </section>

            <section className="b-cmap-col b-cmap-detail" aria-label="Objective">
              {detail && lo ? <ObjectiveDetailColumn d={detail} lo={lo} grade={grade.grade} subject={subject.code} /> : <p className="b-cmap-empty">Pick an objective.</p>}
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

const flags = (o: ObjectiveLine): Record<Step, number> => ({ cambridge: +o.cambridge, lesson: +o.lesson, questions: +o.questions, assessed: +o.assessed });
