import { notFound } from "next/navigation";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { EntityLink } from "@/components/entity-link";
import { EmptyState } from "@/components/empty-state";
import { Section } from "@/components/section";
import { ChatThread } from "@/components/chat-thread";
import { ChatFiles, type ChatFile } from "../../chat/files";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { needRight } from "@/lib/rights";
import { schoolToday, schoolZone } from "@/lib/school-clock";
import { messages, staffNames, task, STATE_WORDS } from "@/lib/work";
import { documents } from "../../../setup/documents/data";
import { ChatBox, DoneButton, EditTask, StateControl } from "./task-parts";

// One task as its own page (ADR 0260, drawing SO-work-task): who, when, "How we do this" from the playbook, the documents to use or send,
// and the talk. On me, an event and a chat link here. Opening it as the owner tells the database it was seen (no WhatsApp nudge after).
const NEED = { must_send: "Must send", reference: "Reference", fill_in: "Fill in" } as const;
const UUID = /^[0-9a-f-]{36}$/;

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaff();
  await needRight("work");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const t = await task(id);
  if (!t) notFound();
  await sql`select public.task_seen(${id}::uuid)`;
  const [thread, docList, zone, today, staff] = await Promise.all([
    sql<{ thread: string | null }[]>`select public.chat_for('task', ${id}::uuid) as thread`,
    documents(),
    schoolZone(),
    schoolToday(),
    t.may_run ? staffNames() : Promise.resolve([]),
  ]);
  const talk = thread[0]?.thread ? await messages(thread[0].thread) : [];
  const byId = new Map(docList.map((d) => [d.id, d]));
  const mustSend = t.docs.filter((d) => d.need === "must_send").map((d) => ({ id: d.document_id, title: byId.get(d.document_id)?.title ?? "A document" }));
  const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace("Sept", "Sep");
  const when = (d: Date) => d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: zone }).replace("Sept", "Sep");
  const late = t.state !== "done" && !!t.due_on && t.due_on < today;
  const how = t.how;
  const hasHow = !!how && !!(how.instructions || how.dos?.length || how.donts?.length);
  const mine = t.owner_id === me.id;

  return (
    <Screen
      stage="Work · a task"
      title={t.title}
      purpose="Who does it, by when, how we do it, the documents to use or send, and the talk about it, all in one place."
      trail={<Link href="/work" className="text-[var(--link)] underline">‹ Work</Link>}
      action={t.state === "done" ? undefined : <DoneButton id={t.id} must={mustSend} />}
    >
      <Section title="This task" label="This task">
        <dl className="m-0 flex flex-wrap gap-x-[var(--space-4)] gap-y-[var(--space-2)]" data-task-facts>
          <div><dt className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Event</dt><dd className="m-0">{t.event_id ? <Link href={`/work/events/${t.event_id}`} className="text-[var(--link)] underline">{t.event}</Link> : "On its own"}</dd></div>
          <div><dt className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Owner</dt><dd className="m-0">{t.owner_id ? <EntityLink kind="staff" id={t.owner_id}>{t.owner}</EntityLink> : "Nobody yet"}</dd></div>
          <div><dt className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Asked by</dt><dd className="m-0"><EntityLink kind="staff" id={t.asked_by}>{t.asker}</EntityLink></dd></div>
          <div><dt className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Due</dt><dd className={`m-0 whitespace-nowrap ${late ? "font-semibold text-[var(--state-late)]" : ""}`}>{t.due_on ? `${day(t.due_on)}${t.due_time ? `, ${t.due_time.slice(0, 5)}` : ""}${late ? " · late" : ""}` : "No date"}</dd></div>
          <div><dt className="text-[length:var(--text-label)] text-[var(--ink-muted)]">State</dt><dd className="m-0" data-task-state>{STATE_WORDS[t.state]}{t.urgent ? " · Urgent" : ""}</dd></div>
        </dl>
        {t.state === "done" ? (
          <p className="m-0 mt-[var(--space-2)]" data-task-done-note>{t.done_note ? `Done. Note: ${t.done_note}` : "Done."}</p>
        ) : (
          <div className="mt-[var(--space-2)]"><StateControl id={t.id} state={t.state} /></div>
        )}
        {t.may_run || mine ? <div className="mt-[var(--space-2)]"><EditTask task={t} staff={staff} runs={t.may_run} /></div> : null}
      </Section>

      <Section title="How we do this" label="How we do this" why={hasHow && how?.playbook ? `${how.playbook} playbook${how.keeper ? ` · kept by ${how.keeper}` : ""}` : undefined}>
        {hasHow && how ? (
          <div className="grid gap-[var(--space-2)]" data-task-how>
            {how.instructions ? <p className="m-0 whitespace-pre-line">{how.instructions}</p> : null}
            {how.dos?.length ? <div><h3 className="m-0 text-[length:var(--text-body)]">Do</h3><ul className="m-0 pl-[var(--space-4)]">{how.dos.map((x, i) => <li key={i}>{x}</li>)}</ul></div> : null}
            {how.donts?.length ? <div><h3 className="m-0 text-[length:var(--text-body)]">Don&apos;t</h3><ul className="m-0 pl-[var(--space-4)]">{how.donts.map((x, i) => <li key={i}>{x}</li>)}</ul></div> : null}
          </div>
        ) : (
          <EmptyState>No instructions came with this task. Ask {t.asker ?? "who asked"} in the talk below.</EmptyState>
        )}
      </Section>

      <Section title="Documents" count={t.docs.length} label="Documents">
        {t.docs.length ? (
          <ul className="m-0 grid list-none gap-[var(--space-1)] p-0" data-task-docs>
            {t.docs.map((d) => {
              const doc = byId.get(d.document_id);
              return (
                <li key={d.document_id} className="flex flex-wrap items-center gap-[var(--space-2)]" data-doc={d.document_id}>
                  <span className="font-semibold">{doc?.title ?? d.title ?? "A document"}</span>
                  <span className={`text-[length:var(--text-caption)] ${d.need === "must_send" ? "font-semibold text-[var(--state-late)]" : "text-[var(--ink-muted)]"}`}>{NEED[d.need]}</span>
                  {doc ? <a href={`/setup/documents/file?v=${doc.version_id}`} target="_blank" rel="noopener" className="inline-flex min-h-[var(--tap)] items-center text-[var(--link)] underline">Open</a> : <span className="text-[var(--ink-muted)]">Not open to you</span>}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState>No documents with this task.</EmptyState>
        )}
      </Section>

      <Section title="Conversation" count={talk.length} label="Conversation">
        <ChatThread
          label="Conversation about this task"
          empty="No messages yet. Write the first."
          messages={talk.map((m) => ({ kind: m.kind === "system" || m.author_id === me.id ? "school" : "parent", who: m.kind === "system" ? "Work" : (m.author ?? "Someone"), when: when(m.created_at), text: m.withdrawn ? "Withdrawn." : m.body }))}
        />
        {/* files sent in the task's chat (kit ChatThread draws words only): each with who sent it and when */}
        {talk.some((m) => !m.withdrawn && m.files?.length) ? (
          <div className="mt-[var(--space-2)] grid gap-[var(--space-1)]" data-task-files>
            <h3 className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">Files in this conversation</h3>
            {talk.filter((m) => !m.withdrawn && m.files?.length).map((m) => (
              <div key={m.id} className="grid gap-[var(--space-0)]">
                <span className="text-[length:var(--text-caption)] text-[var(--ink-muted)]">{m.author ?? "Someone"} · {when(m.created_at)}</span>
                <ChatFiles files={m.files as unknown as ChatFile[]} />
              </div>
            ))}
          </div>
        ) : null}
        <div className="mt-[var(--space-2)]"><ChatBox id={t.id} /></div>
      </Section>
    </Screen>
  );
}
