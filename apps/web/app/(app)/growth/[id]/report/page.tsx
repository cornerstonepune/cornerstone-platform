// A child's report card (goals/u6-report-card.yaml) — one page for the educator and the child's parents: what every
// answer showed, the skill map, what is going well, what they are working on with their own example, and what happens
// next in class and at home. Only answers an educator signed off count; the card says how many are still waiting.
import { figure } from "@/lib/figures";
import { notFound } from "next/navigation";
import { EntityLink } from "@/components/entity-link";
import { Body, Notice, PageHeader, Panel } from "@/components/parts";
import { StatTiles } from "@/components/stat-tile";

const FACT_TONE = { green: "ok", amber: "wait", red: "act", grey: "quiet" } as const;
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { EngineDown, engineGet } from "@/lib/engine";
import { childHeader, grades } from "@/lib/queries";
import { around, coverage, skillMap } from "@/lib/queries-report";
import { colourRules } from "@/lib/colours";
import { childStates } from "@/lib/states";
import { subjectOf } from "@/lib/subject";
import { fmtDate } from "../answers";
import { GoingWell, NextSteps, Signals, WorkingOn, type Report } from "./parts";
import { PrintButton } from "./print-button";
import { ChildTabs, viewHref } from "../tabs";
import { ActionLink } from "@/components/ui/action";
import { childBar, childName } from "../child-bar";
import { reportOf, reportWords } from "@/lib/queries-reports";
import { MapKey, SkillMap } from "./skill-map";
import { needRight } from "@/lib/rights";

type Props = { params: Promise<{ id: string }> };

async function report(id: string): Promise<Report | string> {
  try {
    const res = await engineGet(`/report/${id}`);
    return res.ok
      ? ((await res.json()) as Report)
      : `The engine could not make the report (${res.status}).`;
  } catch (e) {
    return e instanceof EngineDown
      ? e.message
      : "The engine could not make the report.";
  }
}

export default async function ReportCard({ params }: Props) {
  await needRight("children");
  const me = await requireStaff();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [child, all, cov, rep, g, states, rules] = await deadline(
    Promise.all([
      childHeader(id, me.email),
      skillMap(id),
      coverage(id),
      report(id),
      grades(),
      childStates(),
      colourRules(),
    ]),
  );
  if (!child) notFound();
  const nodes = around(all, g.ord(child.band));
  const subject = await deadline(subjectOf(nodes.map((n) => n.code)));
  const name = child.first_name;
  const who = <EntityLink kind="child" id={id}>{name}</EntityLink>;
  const assessed = nodes.filter((n) => n.state);
  const count = (c: string) =>
    assessed.filter((n) => states.of(n.state).colour === c).length;
  const waiting = cov.answers - cov.signed;
  const [first, last] = [fmtDate(cov.first), fmtDate(cov.last)];
  const when = cov.first
    ? first === last
      ? first
      : `${first} – ${last}`
    : "no signed-off answers yet";

  const bar = await childBar(child, me);
  return (
    <>
      <PageHeader
        stage={`Children · report card · ${child.section}`}
        title={childName(child)}
        heading={<EntityLink kind="child" id={id}>{childName(child)}</EntityLink>}
        sub="The report card, as it prints."
        lead={`Sr. No. ${child.roll_no} · ${g.name(child.band)} · ${subject} · ${when}`}
      />
      <Body>
        <div className="mb-4 grid gap-3 print:hidden">
          <div className="flex flex-wrap items-center gap-[var(--space-2)]">
            {bar.note}
            <PrintButton />
            {bar.links}
          </div>
          <ChildTabs id={id} current="report" says={{ parent: reportWords(await deadline(reportOf(id))).short }} />
          {waiting > 0 ? null : bar.banner}
        </div>
        {/* the card's own line is its "to check" banner: one notice, with Check when an answer waits for this reader */}
        {waiting > 0 ? (
          <div {...(bar.waiting ? { "data-to-check": "" } : {})}>
            <Notice tone="terracotta">
              <span className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
                <span>
                  {waiting} of {cov.answers} answers on {who}&apos;s papers still
                  wait for an educator; this card counts only the {cov.signed} signed
                  off.
                </span>
                {bar.waiting ? (
                  <span className="print:hidden">
                    <ActionLink kind="check" href={viewHref(id, "tocheck")}>
                      Check
                    </ActionLink>
                  </span>
                ) : null}
              </span>
            </Notice>
          </div>
        ) : cov.signed ? (
          <Notice tone="neem">
            Every answer on this card was checked and signed off by an educator:{" "}
            <span {...figure("answers.signed", cov.signed, id)}>{cov.signed} answers</span> on {cov.papers} paper
            {cov.papers === 1 ? "" : "s"}.
          </Notice>
        ) : null}

        <div className="mb-5" data-testid="tiles">
          <StatTiles
            label="Skills by colour"
            stats={(["green", "amber", "red", "grey"] as const).map((c) => ({
              id: c,
              n: count(c),
              tone: FACT_TONE[c],
              marks: c === "red" ? figure("skills.needs-help", count(c), id) : undefined,
              line: `skill${count(c) === 1 ? "" : "s"} · ${states.colours[c].count_words}`,
            }))}
          />
        </div>
        <Signals cov={cov} nodes={nodes} id={id} />

        <div className="mb-5">
          <Panel
            title="Skill map"
            label="Skill map panel"
            aside={`${assessed.length} of the ${nodes.length} skills on this map assessed`}
          >
            <SkillMap nodes={nodes} band={child.band} states={states} />
            <MapKey states={states} rules={rules} />
          </Panel>
        </div>

        {typeof rep === "string" ? (
          <Notice tone="terracotta">{rep}</Notice>
        ) : (
          <>
            <div className="mb-5 grid gap-5 md:grid-cols-2 print:break-inside-avoid">
              <Panel title="Going well" label="Going well">
                <GoingWell name={name} report={rep} nodes={nodes} states={states} rules={rules} />
              </Panel>
              <Panel title="Working on" label="Working on">
                <WorkingOn name={name} report={rep} />
              </Panel>
            </div>
            <h2 className="mb-3 text-body">What happens next</h2>
            <NextSteps id={id} name={name} report={rep} nodes={nodes} />
          </>
        )}
      </Body>
    </>
  );
}
