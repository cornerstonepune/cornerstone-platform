import { notFound } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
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
const LIST = "m-0 grid list-disc gap-[var(--space-1)] pl-[var(--space-4)]";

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
      stage="Work"
      title={p.name}
      trail={
        <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">
          <Link href="/work/playbooks">Playbooks</Link> › {p.name}
        </p>
      }
      purpose={p.purpose ?? (p.kind === "event" ? "An event, step by step." : "A job, step by step.")}
      action={keeper ? <StepEditor playbook={p.id} roles={roles} library={library} kind={p.kind} /> : undefined}
    >
      <p className="m-0 flex flex-wrap gap-x-[var(--space-3)] text-[var(--ink-muted)]">
        <span>{p.kind === "event" ? "Event" : "Job"}</span>
        <span>
          Keeper: {p.keeper ? <EntityLink kind="staff" id={p.keeper_id}>{p.keeper}</EntityLink> : "nobody yet"}
        </span>
        <span>
          Used {p.used} time{p.used === 1 ? "" : "s"}
          {p.last_used ? `, last in ${monthOf(p.last_used)}` : ""}
        </span>
        {must ? <span>{must} document{must === 1 ? "" : "s"} must be sent</span> : null}
      </p>
      {keeper ? (
        <p className="m-0 mt-[var(--space-2)] flex flex-wrap gap-[var(--space-2)]">
          <PlaybookEditor playbook={{ id: p.id, name: p.name, kind: p.kind, purpose: p.purpose, keeper_id: p.keeper_id }} staff={staff} />
          <RemovePlaybook playbook={p.id} />
        </p>
      ) : null}
      <Section title="Steps" count={steps.length} why="In time order. Each task made from a step keeps these words." label="Steps">
        {steps.length ? (
          <ol className="m-0 grid list-none gap-[var(--space-3)] p-0">
            {steps.map((s) => (
              <li key={s.id} className="grid gap-[var(--space-2)] border-t border-[var(--line)] pt-[var(--space-3)]" data-step={s.id}>
                <div className="flex flex-wrap items-baseline gap-x-[var(--space-3)] gap-y-[var(--space-1)]">
                  <span className="whitespace-nowrap font-semibold text-[var(--ink-muted)]">{WHEN(s.days_before, p.kind)}</span>
                  <h3 className="m-0 text-[length:var(--text-title-small)] font-semibold">{s.title}</h3>
                  <span className="text-[var(--ink-muted)]">{s.role_label ?? "Whoever the owner picks"}</span>
                  {keeper ? <StepEditor playbook={p.id} step={s} roles={roles} library={library} kind={p.kind} /> : null}
                </div>
                {s.instructions ? <p className="m-0 max-w-[70ch] whitespace-pre-line">{s.instructions}</p> : null}
                {s.dos.length || s.donts.length ? (
                  <div className="grid gap-[var(--space-3)] sm:grid-cols-2">
                    {s.dos.length ? (
                      <div>
                        <h4 className="m-0 text-[length:var(--text-label)] font-semibold text-[var(--state-ok)]">Do</h4>
                        <ul className={LIST}>
                          {s.dos.map((t, i) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {s.donts.length ? (
                      <div>
                        <h4 className="m-0 text-[length:var(--text-label)] font-semibold text-[var(--state-late)]">Don&apos;t</h4>
                        <ul className={LIST}>
                          {s.donts.map((t, i) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {s.docs.length ? (
                  <ul className="m-0 grid list-none gap-[var(--space-1)] p-0" aria-label="Documents">
                    {s.docs.map((d) => (
                      <li key={d.document_id} className="flex flex-wrap items-center gap-x-[var(--space-2)]" data-doc-need={d.need}>
                        <Link href={`/setup/documents?q=${encodeURIComponent(d.title ?? "")}`} className="inline-flex min-h-[var(--tap)] items-center">
                          {d.title ?? "A document"}
                        </Link>
                        <span className={d.need === "must_send" ? "font-semibold text-[var(--state-late)]" : "text-[var(--ink-muted)]"}>{NEED_WORDS[d.need]}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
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
