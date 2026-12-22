import { notFound } from "next/navigation";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { NotYours } from "@/components/not-yours";
import { Section } from "@/components/section";
import { ActionLink } from "@/components/ui/action";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { schoolToday } from "@/lib/school-clock";
import { DAY, mayHold, talk } from "../data";
import { Tick } from "../tick";

// One 1:1 as it was signed (ADR 0277): the summary, the actions as they stand now (ticked here by who does them or who held it), and the words
// of the talk, folded. Seen only by the person, who held it, coordinators, heads and founders: anyone else gets "not found".
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
      stage="Staff · 1:1s"
      title={`1:1 · ${t.with_name ?? ""} · ${DAY(t.held_on)}`}
      heading={<span>1:1 · <EntityLink kind="staff" id={t.with_staff}>{t.with_name ?? ""}</EntityLink> · {DAY(t.held_on)}</span>}
      purpose={`Held by ${t.held_name ?? "a coordinator"} and signed on ${DAY(t.signed_at)}. Kept as it was signed; a correction is said at the next 1:1.`}
      trail={<Link href="/staff/one-to-one" className="text-[var(--link)] underline">‹ 1:1s</Link>}
      action={holds ? <ActionLink kind="make" href={`/staff/one-to-one/new?with=${t.with_staff}`}>Next 1:1</ActionLink> : undefined}
      next={null}
    >
      <Section title="Summary" label="Summary">
        <p className="m-0 max-w-prose whitespace-pre-line" data-talk-summary>{t.summary}</p>
      </Section>
      <Section title="Actions" count={t.actions.length ? `${open} open of ${t.actions.length}` : 0} why="Each is on its owner's My jobs. Tick it when it is done." label="Actions">
        {t.actions.length ? (
          <ul className="m-0 grid max-w-xl list-none p-0">
            {t.actions.map((a) => {
              const late = a.state !== "done" && !!a.due_on && a.due_on < today;
              return (
                <li key={a.task_id} className="flex items-start gap-[var(--space-2)] border-b border-[var(--line)] py-[var(--space-2)]" data-talk-action={a.task_id}>
                  <Tick task={a.task_id} done={a.state === "done"} title={a.title} />
                  <span className="grid">
                    <span className={`font-semibold ${a.state === "done" ? "text-[var(--ink-muted)] line-through" : ""}`}>{a.title}</span>
                    <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">
                      {a.owner_id ? <EntityLink kind="staff" id={a.owner_id}>{a.owner ?? ""}</EntityLink> : "Nobody"} · {a.due_on ? `due ${DAY(a.due_on)}` : "no date"}
                      {a.state === "done" && a.done_at ? ` · done ${DAY(a.done_at)}` : ""}
                      {late ? <strong className="ml-[var(--space-1)] text-[var(--state-late)]">late</strong> : null}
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
      <Section title="The words of the talk" label="The words of the talk">
        {t.words ? (
          <details className="max-w-prose">
            <summary className="min-h-[var(--tap)] cursor-pointer text-[var(--link)] underline">Show the words ({t.words.split(/\s+/).length} words)</summary>
            <p className="whitespace-pre-line text-[var(--ink-muted)]" data-talk-words>{t.words}</p>
          </details>
        ) : (
          <EmptyState>Only the summary was written down for this 1:1.</EmptyState>
        )}
      </Section>
    </Screen>
  );
}
