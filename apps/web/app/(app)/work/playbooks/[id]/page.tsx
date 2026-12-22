import { notFound } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { EmptyState } from "@/components/empty-state";
import { Band, CueRow, CueTile, DosDonts, Fact, Who } from "@/components/cue";
import { StatusChip } from "@/components/status-chip";
import { Icon } from "@/lib/icons";
import Link from "@/components/link";
import { Section } from "@/components/section";
import { requireStaff } from "@/lib/auth";
import { needRight, requireRight } from "@/lib/rights";
import { playbooks, playbookSteps } from "@/lib/work";
import { keeperChoices, libraryDocs, monthOf, rolesOfSchool } from "../data";
import { PlaybookEditor, RemovePlaybook, StepEditor } from "../editors";
import { NEED_WORDS } from "../need-words";

// Work › one playbook (ADR 0260): its steps in time order, each with who, when, the instructions, the do's and don'ts and the documents it
// needs, and what each document is for. The keeper (right `playbooks`) changes the playbook, adds, changes and takes away steps.
const UUID = /^[0-9a-f-]{36}$/;
const WHEN = (d: number, kind: "event" | "job") => (d === 0 ? (kind === "event" ? "On the day" : "On the due day") : `${d} day${d === 1 ? "" : "s"} before`);

export default async function PlaybookPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  await needRight("work");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [all, steps, keeper] = await Promise.all([playbooks(), playbookSteps(id), requireRight("playbooks")]);
  const p = all.find((x) => x.id === id);
  if (!p) notFound();
  const [roles, library, staff] = keeper ? await Promise.all([rolesOfSchool(), libraryDocs(), keeperChoices()]) : [[], [], []];
  const must = steps.reduce((n, s) => n + s.docs.filter((d) => d.need === "must_send").length, 0);

  return (
    <Screen
      stage=""
      title={p.name}
      trail={
        <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">
          <Link href="/work/playbooks">Playbooks</Link> › {p.name}
        </p>
      }
      purpose="A job the school does the same way each time, step by step."
      lead={p.purpose}
      action={keeper ? <StepEditor playbook={p.id} roles={roles} library={library} kind={p.kind} /> : undefined}
    >
      <Band lead={<CueTile cue={p.kind === "event" ? "event" : "playbook"} big />} label="This playbook at a glance">
        <span className="b-glance-f">
          <Who id={p.keeper_id} name={p.keeper} />
          <Fact icon="checklist">{steps.length} {steps.length === 1 ? "step" : "steps"}</Fact>
          {must ? <Fact icon="attached">{must} to send</Fact> : null}
          <Fact icon="history">{p.used ? `Used ${p.used === 1 ? "once" : `${p.used} times`}${p.last_used ? `, last ${monthOf(p.last_used)}` : ""}` : "Not used yet"}</Fact>
        </span>
        {keeper ? (
          <span className="b-glance-f">
            <PlaybookEditor playbook={{ id: p.id, name: p.name, kind: p.kind, purpose: p.purpose, keeper_id: p.keeper_id }} staff={staff} />
            <RemovePlaybook playbook={p.id} />
          </span>
        ) : null}
      </Band>
      <Section title="Steps" count={steps.length} label="Steps">
        {steps.length ? (
          <ol className="b-steps-l">
            {steps.map((s) => (
              <li key={s.id} data-step={s.id}>
                <span className="b-step-when" data-when={s.days_before}>
                  {s.days_before === 0 ? <Icon name="event" size={24} /> : <b>{s.days_before}</b>}
                  {s.days_before === 0 ? WHEN(0, p.kind) : ` ${s.days_before === 1 ? "day" : "days"} before`}
                </span>
                <div className="b-step-b">
                  <div className="b-step-h">
                    <span className="grid gap-[var(--space-0)]">
                      <h3>{s.title}</h3>
                      <Fact icon="child">{s.role_label ?? "Whoever the owner picks"}</Fact>
                    </span>
                    {keeper ? <StepEditor playbook={p.id} step={s} roles={roles} library={library} kind={p.kind} /> : null}
                  </div>
                  {s.instructions ? <p className="m-0 max-w-[70ch] whitespace-pre-line">{s.instructions}</p> : null}
                  <DosDonts dos={s.dos} donts={s.donts} />
                  {s.docs.length ? (
                    <ul className="b-docs" aria-label="Documents">
                      {s.docs.map((d) => (
                        <li key={d.document_id} data-doc-need={d.need}>
                          <CueRow cue="document" title={<Link href={`/setup/documents?q=${encodeURIComponent(d.title ?? "")}`}>{d.title ?? "A document"}</Link>}>
                            {d.need === "must_send" ? <StatusChip state="doNow" words={NEED_WORDS[d.need]} compact /> : <Fact icon={d.need === "fill_in" ? "correct" : "details"}>{NEED_WORDS[d.need]}</Fact>}
                          </CueRow>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState action={keeper ? <StepEditor playbook={p.id} roles={roles} library={library} kind={p.kind} /> : undefined}>
            {keeper ? "No steps yet. Add the first one: what is done, by whom, how many days before." : "No steps yet. Whoever keeps this playbook adds them."}
          </EmptyState>
        )}
      </Section>
    </Screen>
  );
}
