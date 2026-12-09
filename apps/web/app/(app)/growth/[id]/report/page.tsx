// A child's report card (goals/u6-report-card.yaml) — one page for the educator and the child's parents: what every
// answer showed, the skill map, what is going well, what they are working on with their own example, and what happens
// next in class and at home. Only answers an educator signed off count; the card says how many are still waiting.
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { EntityLink } from "@/components/entity-link";
import { Body, Notice, PageHeader, Panel, Tile } from "@/components/parts";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { EngineDown, engineGet } from "@/lib/engine";
import { childHeader, grades } from "@/lib/queries";
import { around, coverage, skillMap } from "@/lib/queries-report";
import { RAG_TONE } from "@/lib/rag";
import { colourRules } from "@/lib/colours";
import { childStates } from "@/lib/states";
import { subjectOf } from "@/lib/subject";
import { fmtDate } from "../answers";
import { GoingWell, NextSteps, Signals, WorkingOn, type Report } from "./parts";
import { PrintButton } from "./print-button";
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

  return (
    <>
      <PageHeader
        stage={`Children · report card · ${child.section}`}
        title={name}
        heading={who}
        sub={`Roll ${child.roll_no} · ${g.name(child.band)} · ${subject} · ${when}`}
      />
      <Body>
        <p className="mb-4 flex flex-wrap gap-2 print:hidden">
          <Link href={`/growth/${id}`} className="chip">
            ← <EntityLink kind="child" id={id} inside>{name}</EntityLink>&apos;s page
          </Link>
          <Link href={`/growth/${id}/parent`} className="chip">
            Parent report →
          </Link>
          <PrintButton />
        </p>
        {waiting > 0 ? (
          <Notice tone="terracotta">
            {waiting} of {cov.answers} answers on {who}&apos;s papers still
            wait for an educator; this card counts only the {cov.signed} signed
            off.
          </Notice>
        ) : cov.signed ? (
          <Notice tone="neem">
            Every answer on this card was checked and signed off by an educator:{" "}
            {cov.signed} answers on {cov.papers} paper
            {cov.papers === 1 ? "" : "s"}.
          </Notice>
        ) : null}

        <div
          className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4"
          data-testid="tiles"
        >
          {(["green", "amber", "red", "grey"] as const).map((c) => (
            <Tile
              key={c}
              tone={RAG_TONE[c]}
              n={count(c)}
              words={`skill${count(c) === 1 ? "" : "s"} · ${states.colours[c].count_words}`}
            />
          ))}
        </div>
        <Signals nodes={nodes} />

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
