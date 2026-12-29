import { classSaid } from "@/lib/grade-said";
import { notFound, redirect } from "next/navigation";
import Link from "@/components/link";
import { Body, Notice, PageHeader, Panel } from "@/components/parts";
import { requireStaff } from "@/lib/auth";
import { NotYours } from "@/components/not-yours";
import { childSection, isMine } from "@/lib/scope";
import { reachOf } from "@/lib/reach";
import { deadline } from "@/lib/deadline";
import { engineSend } from "@/lib/engine";
import { customHref, readArea, readDraw, seeHref, type Area } from "@/lib/next-paper";
import { CHANGED, DifferentQuestions, Questions } from "@/components/questions";
import { levels } from "@/lib/levels";
import { lineTopics, repeatWords } from "@/lib/maker";
import { countedSkillSets, grades } from "@/lib/queries";
import { oneChild } from "@/lib/queries-make";
import { schoolWeek } from "@/lib/school-clock";
import { approveCustom } from "../actions";
import { MakerLines } from "../lines";
import { needRight } from "@/lib/rights";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
type Plan = { seen: string; areas: { skill_set: string; name: string; level: string; seen_before: number; questions: { item_key: string; text: string }[] }[] };

const ROWS = 4; // lines on the form to start with; the educator adds as many more as the paper needs
const all = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);

// A paper a teacher chooses for one child (goals/m1-make-papers.yaml): any skills, a level each, how many
// questions, each line a topic first (ADR 0081). The engine draws them from the bank — first those the child was not
// given lately, then those given longest ago (ADR 0080) — and the teacher sees every question before approving, asks for
// different ones as often as they like (`draw`), and approving prints the ones shown (goals/preview-before-print.yaml).
export default async function CustomPaper({ searchParams }: Props) {
  await needRight("assessments");
  const me = await requireStaff();
  const q = await searchParams;
  const id = all(q.child)[0] ?? "";
  // a paper is for one child: with none chosen, Home assessments is where a class and then a child are chosen
  if (!id) redirect("/make");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const section = await deadline(childSection(id));
  if (!isMine(await reachOf(me), section)) return <NotYours what="This child's class" />;
  // every skill, each saying whether the child's class was taught it: the educator's choice decides (ADR 0081)
  const [child, sets, g, { usual }] = await deadline(
    Promise.all([oneChild(id, me.email), countedSkillSets({ untaught: true, section: section ?? "" }), grades(), levels()]),
  );
  if (!child) notFound();

  // The form sends each line as `s` (skill~level) and `n` (how many); a link may carry whole areas as `a`.
  const s = all(q.s);
  const n = all(q.n);
  const areas: Area[] = [
    ...all(q.a).map(readArea),
    ...s.map((v, i) => (v && n[i] ? readArea(`${v}~${n[i]}`) : null)),
  ].filter((a): a is Area => !!a);
  const week = await schoolWeek();
  const draw = readDraw(all(q.draw)[0]);
  let plan: Plan | null = null;
  let refused = "";
  if (areas.length) {
    const res = await engineSend(`/child/${id}/paper/plan`, { week, areas, draw });
    if (res.ok) plan = (await res.json()) as Plan;
    else refused = ((await res.json().catch(() => ({}))) as { detail?: unknown }).detail?.toString() ?? `The engine refused (${res.status}).`;
  }
  const lines = Array.from({ length: Math.max(ROWS, areas.length) }, (_, i) => areas[i]);

  return (
    <>
      <PageHeader
        stage=""
        title={`A home assessment for ${child.first_name}`}
        sub="Choose as many skills as you like, a level for each, and how many questions. You see every question before it prints; the child has seen none of them."
      />
      <Body>
        <div className="mb-5 flex flex-wrap gap-3">
          <Link href={`/make/${encodeURIComponent(child.section)}`} className="chip">
            ← {classSaid(child.section)} · home assessments
          </Link>
          <Link href={`/growth/${id}`} className="chip">
            {child.first_name}&rsquo;s map
          </Link>
        </div>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
          <Panel title="Choose the paper">
            <form method="get" action="/make/custom" aria-label="Choose the paper" className="grid gap-3">
              <input type="hidden" name="child" value={id} />
              <MakerLines
                key={lines.map((a) => (a ? `${a.skill_set}~${a.level}~${a.n}` : "")).join("|")}
                topics={lineTopics(g, sets, child.band, null, ROWS, usual)}
                usual={usual}
                start={lines.map((a) => (a ? `${a.skill_set}~${a.level}~${a.n}` : ""))}
                least={ROWS}
              />
              <button className="btn self-start" type="submit">
                See the paper
              </button>
            </form>
          </Panel>

          <section aria-label="The paper">
            <Panel title="The paper" aside={plan ? `${plan.areas.reduce((t, a) => t + a.questions.length, 0)} questions` : undefined}>
              {all(q.changed).length ? <Notice tone="terracotta">{CHANGED}</Notice> : null}
              {refused ? <Notice tone="terracotta">{refused}</Notice> : null}
              {plan ? (
                <>
                  {plan.areas.map((a) => (
                    <div key={`${a.skill_set}~${a.level}`} className="mb-4">
                      <h3 className="mb-1 text-[length:var(--text-label)]">
                        {a.name} · {a.level}
                      </h3>
                      <Questions name={a.name} level={a.level} questions={a.questions} />
                    </div>
                  ))}
                  {repeatWords(plan.areas) ? <p className="note mb-3">{repeatWords(plan.areas)}</p> : null}
                  <form action={approveCustom}>
                    <input type="hidden" name="child" value={id} />
                    <input type="hidden" name="week" value={week} />
                    {areas.map((a) => (
                      <input key={`${a.skill_set}~${a.level}`} type="hidden" name="a" value={`${a.skill_set}~${a.level}~${a.n}`} />
                    ))}
                    <input type="hidden" name="draw" value={draw} />
                    <input type="hidden" name="seen" value={plan.seen} />
                    <div className="flex flex-wrap items-center gap-2">
                      <button className="btn" type="submit">
                        Approve and print
                      </button>
                      <DifferentQuestions href={customHref(id, areas, draw + 1)} />
                      <a href={seeHref(id, week, areas, draw)} target="_blank" rel="noreferrer" className="ml-1">
                        See it as it will print
                      </a>
                    </div>
                  </form>
                </>
              ) : !refused ? (
                <p className="note">Choose at least one skill and how many questions, then see the paper.</p>
              ) : null}
            </Panel>
          </section>
        </div>
      </Body>
    </>
  );
}
