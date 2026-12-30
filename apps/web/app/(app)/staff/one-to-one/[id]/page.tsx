import { Crumbs } from "@/components/crumbs";
import { notFound } from "next/navigation";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { Band, DayTile, Fact, Who, WorkBar } from "@/components/cue";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { NotYours } from "@/components/not-yours";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { schoolToday } from "@/lib/school-clock";
import { DAY, mayHold, talk } from "../data";
import { Tick } from "../tick";

// One 1:1 as it was signed (ADR 0277): the summary, the actions as they stand now (ticked here by who does them or who held it), and the words
// of the talk, folded. Seen only by the person, who held it, coordinators, heads and founders: anyone else gets "not found".
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const words = (t: string) => {
  const n = t.trim().split(/\s+/).length;
  return `${n} ${n === 1 ? "word" : "words"}`;
};

export default async function OneToOne({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  if (!(await requireRight("leave"))) return <NotYours what="1:1s" right />;
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [t, holds, today] = await Promise.all([talk(id), mayHold(), schoolToday()]);
  if (!t) notFound();
  const open = t.actions.filter((a) => a.state !== "done").length;
  return (
    <Screen
      stage=""
      title={`1:1 · ${t.with_name ?? ""} · ${DAY(t.held_on)}`}
      heading={<EntityLink kind="staff" id={t.with_staff}>{t.with_name ?? ""}</EntityLink>}
      purpose=""
      trail={<Crumbs parts={[{ label: "1:1s", href: "/staff/one-to-one" }]} here={t.with_name ?? "One 1:1"} />}
      action={holds ? <ActionLink kind="make" icon="record" primary href={`/staff/one-to-one/new?with=${t.with_staff}`}>Next 1:1</ActionLink> : undefined}
      next={null}
    >
      <Band lead={<DayTile date={t.held_on} big />} label="This 1:1 at a glance">
        <span className="b-glance-f">
          <Fact icon="one-to-one">Held by</Fact>
          <Who id={t.held_by} name={t.held_name} />
          <StatusChip state="done" words={`Signed ${DAY(t.signed_at)}`} />
        </span>
        {t.actions.length ? <WorkBar done={t.actions.length - open} late={t.actions.filter((a) => a.state !== "done" && a.due_on && a.due_on < today).length} of={t.actions.length} /> : null}
      </Band>
      <Section title="Summary" label="Summary">
        <p className="m-0 max-w-prose whitespace-pre-line" data-talk-summary>{t.summary}</p>
      </Section>
      <Section title="What we agreed" count={t.actions.length} label="Actions">
        {t.actions.length ? (
          <ul className="m-0 grid max-w-xl list-none p-0">
            {t.actions.map((a) => {
              const late = a.state !== "done" && !!a.due_on && a.due_on < today;
              return (
                <li key={a.task_id} className="flex items-start gap-[var(--space-2)] border-b border-[var(--line)] py-[var(--space-2)]" data-talk-action={a.task_id}>
                  <Tick task={a.task_id} done={a.state === "done"} title={a.title} />
                  <span className="b-cuerow-t">
                    <span className="b-cuerow-n"><Link href={`/work/tasks/${a.task_id}`} data-done={a.state === "done" ? "" : undefined}>{a.title}</Link></span>
                    <span className="b-cuerow-m">
                      <Who id={a.owner_id} name={a.owner} />
                      {a.state === "done" ? <StatusChip state="done" words={a.done_at ? `Done ${DAY(a.done_at)}` : "Done"} compact /> : late ? <StatusChip state="overdue" words={`Late, ${DAY(a.due_on!)}`} compact /> : <Fact icon="week">{a.due_on ? DAY(a.due_on) : "No date"}</Fact>}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState>No actions were agreed in this 1:1.</EmptyState>
        )}
      </Section>
      <Section title="The talk" label="The words of the talk">
        {t.words ? (
          <details className="max-w-prose">
            <summary className="min-h-[var(--tap)] cursor-pointer text-[var(--link)] underline">Show the words ({words(t.words)})</summary>
            <p className="whitespace-pre-line text-[var(--ink-muted)]" data-talk-words>{t.words}</p>
          </details>
        ) : (
          <EmptyState>Only the summary was written down for this 1:1.</EmptyState>
        )}
      </Section>
    </Screen>
  );
}
