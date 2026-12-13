import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { EmptyState } from "@/components/empty-state";
import { GradeChip } from "@/components/grade-chip";
import { ActionLink } from "@/components/ui/action";
import { grades as schoolGrades } from "@/lib/queries";
import { gradesWithObjectives, mapSubjects, objectiveDetail, subjectMap, type Chain, type ObjectiveDetail, type ObjectiveLine, type UnitLine } from "@/lib/curriculum-map";
import { treeAt } from "@/app/(app)/setup/curriculum/tree-path";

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
  cambridge: { label: "No Cambridge", keep: (u) => u.cambridge < u.objectives },
};

const share = (n: number, of: number) => (of ? n / of : 0);
/** Green from 80%, amber from 50%, red under: the one threshold of the map (as the fee bars, frontend rules). */
const stateOf = (n: number, of: number) => (of === 0 ? "quiet" : share(n, of) >= 0.8 ? "ok" : share(n, of) >= 0.5 ? "wait" : "late");
const say = (n: number) => n.toLocaleString("en-IN");
const day = (d: string | null) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "");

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

/** The chain of a unit or an objective as four marks, C L Q A, each green, amber or red. */
function Marks({ of, has }: { of: number; has: Record<Step, number> }) {
  return (
    <span className="b-cmap-marks" aria-label={STEPS.map(([k, w]) => `${w} ${has[k]} of ${of}`).join(", ")}>
      {STEPS.map(([k, w, long]) => (
        <i key={k} data-state={stateOf(has[k], of)} title={`${long}: ${has[k]} of ${of}`} data-mark={k}>
          {w[0]}
        </i>
      ))}
    </span>
  );
}

export async function ChainMap({ q }: { q: Q }) {
  const [subjects, names, listed] = await Promise.all([mapSubjects(), schoolGrades(), gradesWithObjectives()]);
  if (!subjects.length)
    return (
      <Screen stage="" title="Curriculum" purpose="Follow a subject from grade to unit to objective, lesson and questions, and see where the chain breaks.">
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
      purpose="Follow a subject from grade to unit to objective, its lesson and questions. Red shows where the chain breaks; pick it to see why."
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
                <th scope="col" className="r" title="In a unit, Cambridge, a live lesson and enough questions">Whole chain</th>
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
        </section>

        {grade ? (
          <>
          <h2 className="b-cmap-h" id="units">
            {gName(grade.grade)} {subject.name} <span className="b-cmap-why">Pick a unit, then an objective. Red marks show the step that is missing.</span>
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
                        </span>
                        <Marks of={u.objectives} has={u} />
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
                <span className="b-cmap-key">C L Q A: Cambridge, lesson, questions, assessed</span>
              </div>
              <ol className="b-cmap-list">
                {objectives.map((o) => (
                  <li key={o.code}>
                    <Link href={at({ g: grade.grade, u: unit?.code, lo: o.code, gap })} aria-current={o.code === lo?.code ? "true" : undefined} data-objective={o.code} scroll={false}>
                      <span className="b-cmap-ord">{o.ord}</span>
                      <span className="b-cmap-t">{o.title}</span>
                      <Marks of={1} has={flags(o)} />
                    </Link>
                  </li>
                ))}
              </ol>
            </section>

            <section className="b-cmap-col b-cmap-detail" aria-label="Objective">
              {detail && lo ? <Detail d={detail} lo={lo} grade={grade.grade} subject={subject.code} /> : <p className="b-cmap-empty">Pick an objective.</p>}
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
const RELATION: Record<string, string> = { meets: "Meets", partly_meets: "Partly meets", extends: "Goes beyond" };
const KIND: Record<string, string> = { game: "Game", activity: "Activity", story: "Story", real_task: "Real task" };

/** One objective end to end. Each missing step says so and links to where it is fixed. */
function Detail({ d, lo, grade, subject }: { d: ObjectiveDetail; lo: ObjectiveLine; grade: string; subject: string }) {
  const edit = treeAt({ grade, subject, unit: d.heading || undefined, open: `objective:${d.code}` });
  const all = d.kinds.reduce((t, k) => t + Object.values(k.at).reduce((a, b) => a + b, 0), 0);
  const short = d.levels.filter((lv) => d.kinds.reduce((t, k) => t + (k.at[lv] ?? 0), 0) < d.perLevel);
  return (
    <>
      <div className="b-cmap-colh">
        <b>The child can</b>
        <Link href={edit} className="b-cmap-edit" data-edit-objective={d.code}>
          Edit objective
        </Link>
      </div>
      <p className="b-cmap-lo">{d.title}</p>

      <div className="b-cmap-blk" data-part="cambridge">
        <h3>Cambridge</h3>
        {d.cam.length ? (
          d.cam.map((c) => (
            <p key={c.code + c.relation} className="b-cmap-cam">
              <b>{c.code}</b>
              <span data-relation={c.relation}>{RELATION[c.relation] ?? c.relation}</span>
              <span>
                {c.text || "Words not loaded"}
                {c.items.length ? (
                  <ul className="b-cmap-items">
                    {c.items.map((it) => (
                      <li key={it}>{it}</li>
                    ))}
                  </ul>
                ) : null}
              </span>
            </p>
          ))
        ) : (
          <p className="b-cmap-gap" data-state="late">
            Not linked to a Cambridge statement. <Link href={`/setup/curriculum/sign-off?grade=${grade}&tab=nocode`}>See objectives with no code</Link>
          </p>
        )}
      </div>

      <div className="b-cmap-blk" data-part="lesson">
        <h3>Lesson</h3>
        {d.lessons.length ? (
          d.lessons.map((l) => (
            <div key={l.code} className="b-cmap-lesson">
              <b>{l.title}</b>
              <span className="b-cmap-sub">
                {KIND[l.kind] ?? l.kind} · {l.minutes} min · {l.status === "live" ? `live${l.signedAt ? `, signed ${day(l.signedAt)}` : ""}` : l.status} · {l.taught ? "taught" : "not taught yet"}
              </span>
              {l.misconception ? <span className="b-cmap-mis">Watch for: {l.misconception.replace(/^new:\s*/i, "")}</span> : null}
            </div>
          ))
        ) : (
          <p className="b-cmap-gap" data-state="late">
            No lesson yet. <Link href="/setup/curriculum/studio">Lessons are written in the Studio</Link>
          </p>
        )}
      </div>

      <div className="b-cmap-blk" data-part="assessed">
        <h3>Assessed</h3>
        {d.answers ? (
          <p className="b-cmap-facts">
            <span>
              <b>{say(d.answers)}</b> {d.answers === 1 ? "answer" : "answers"}
            </span>
            <span>
              <b>{say(d.children)}</b> {d.children === 1 ? "child" : "children"}
            </span>
            {d.last ? (
              <span>
                last <b>{day(d.last)}</b>
              </span>
            ) : null}
            {d.oldPapers ? <span className="b-cmap-sub">{say(d.oldPapers)} from old scanned papers</span> : null}
          </p>
        ) : (
          <p className="b-cmap-gap" data-state={lo.questions ? "wait" : "late"}>
            No child&rsquo;s answer has reached it yet.
          </p>
        )}
      </div>

      <div className="b-cmap-blk" data-part="questions">
        <h3>
          Questions <span className="b-cmap-n">{say(all)}</span>
          {all ? (
            <ActionLink kind="make" small href="/make" className="b-cmap-make">
              Make a paper
            </ActionLink>
          ) : null}
        </h3>
        {d.kinds.length ? (
          <p className="b-cmap-gap" data-state={short.length ? "wait" : "ok"} data-short={short.join(" ")}>
            {short.length
              ? `Needs ${d.perLevel} at each level; short at ${short.join(", ")}.`
              : `At least ${d.perLevel} at every level.`}
          </p>
        ) : null}
        {d.kinds.length ? (
          <table className="grid b-cmap-q">
            <thead>
              <tr>
                <th scope="col">Kind of question</th>
                {d.levels.map((lv) => (
                  <th key={lv} scope="col" className="r">
                    {lv}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.kinds.map((k) => (
                <tr key={k.skill + k.template} data-kind-row={`${k.skill}/${k.template}`}>
                  <td className="wrap">
                    {k.skill ? (
                      <Link href={`/setup/skill-sets/${encodeURIComponent(k.skill)}`} title="Its levels">
                        {k.skillName}
                      </Link>
                    ) : (
                      k.skillName
                    )}
                    {k.sample ? <span className="b-cmap-sub">e.g. {k.sample}</span> : null}
                  </td>
                  {d.levels.map((lv) => (
                    <td key={lv} className="r">
                      {k.at[lv] ? say(k.at[lv]) : <span className="b-cmap-none">·</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="b-cmap-gap" data-state="late">
            No question tests this objective yet.
          </p>
        )}
      </div>
    </>
  );
}
