import { DAY_MONTH, dashed } from "@/lib/week";
import { notFound } from "next/navigation";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { EntityLink } from "@/components/entity-link";
import { Band, CueRow, CueTile, DayTile, DosDonts, Fact, Who } from "@/components/cue";
import { StatusChip } from "@/components/status-chip";
import { ActionAnchor } from "@/components/ui/action";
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
const NEED = { must_send: "Must send", reference: "Read", fill_in: "Fill in" } as const;
const STATE = { todo: "blank", doing: "next", waiting: "waiting", done: "done" } as const;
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
  const when = (d: Date) => d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: zone }).replace(DAY_MONTH, dashed);
  const late = t.state !== "done" && !!t.due_on && t.due_on < today;
  const daysLate = late && t.due_on ? Math.round((Date.parse(today) - Date.parse(t.due_on)) / 86_400_000) : 0;
  const cue = t.event_id ? "eventTask" : "task";
  const how = t.how;
  const hasHow = !!how && !!(how.instructions || how.dos?.length || how.donts?.length);
  const mine = t.owner_id === me.id;

  return (
    <Screen
      stage="Task"
      title={t.title}
      purpose=""
      trail={<Link href="/work" className="text-[var(--link)] underline">‹ Events</Link>}
      action={t.state === "done" ? undefined : <DoneButton id={t.id} must={mustSend} />}
    >
      <Band lead={t.due_on ? <DayTile date={t.due_on} big /> : <CueTile cue={cue} big />} label="This task at a glance">
        <span className="b-glance-f" data-task-facts>
          <span data-task-state>
            <StatusChip state={STATE[t.state]} words={STATE_WORDS[t.state]} />
          </span>
          {late ? <StatusChip state="overdue" words={`${daysLate} ${daysLate === 1 ? "day" : "days"} late`} /> : t.state !== "done" && t.due_on === today ? <StatusChip state="waiting" words="Due today" /> : null}
          {t.urgent && t.state !== "done" ? <StatusChip state="doNow" words="Urgent" /> : null}
          <Who id={t.owner_id} name={t.owner} />
          {t.due_time ? <Fact icon="time">{`By ${Number(t.due_time.slice(0, 2))}:${t.due_time.slice(3, 5)}`}</Fact> : t.due_on ? null : <Fact icon="week">No date</Fact>}
          {t.event_id ? <Fact icon="event"><Link href={`/work/events/${t.event_id}`}>{t.event}</Link></Fact> : null}
          {t.asked_by === t.owner_id ? null : <Fact icon="educator">Asked by <EntityLink kind="staff" id={t.asked_by}>{t.asker}</EntityLink></Fact>}
        </span>
        {t.state === "done" ? (
          t.done_note ? <p className="m-0" data-task-done-note>{t.done_note}</p> : null
        ) : (
          <span className="b-glance-f">
            <StateControl id={t.id} state={t.state} />
            {t.may_run || mine ? <EditTask task={t} staff={staff} runs={t.may_run} /> : null}
          </span>
        )}
      </Band>

      {hasHow && how ? (
        <Section title="How we do this" label="How we do this" aside={how.playbook ? <Fact icon="from-school">{how.playbook}{how.keeper ? `, kept by ${how.keeper}` : ""}</Fact> : null}>
          <div className="grid gap-[var(--space-2)]" data-task-how>
            {how.instructions ? <p className="m-0 max-w-[70ch] whitespace-pre-line">{how.instructions}</p> : null}
            <DosDonts dos={how.dos ?? []} donts={how.donts ?? []} />
          </div>
        </Section>
      ) : null}

      {t.docs.length ? (
        <Section title="Documents" count={t.docs.length} label="Documents">
          <ul className="b-docs" data-task-docs>
            {t.docs.map((d) => {
              const doc = byId.get(d.document_id);
              return (
                <li key={d.document_id} data-doc={d.document_id}>
                  <CueRow cue="document" title={doc?.title ?? d.title ?? "A document"}>
                    {d.need !== "must_send" ? <Fact icon={d.need === "fill_in" ? "correct" : "details"}>{NEED[d.need]}</Fact> : t.sent_docs.includes(d.document_id) ? <StatusChip state="done" words="Sent" compact /> : <StatusChip state="doNow" words={NEED.must_send} compact />}
                  </CueRow>
                  {doc ? <ActionAnchor kind="check" small icon="details" href={`/setup/documents/file?v=${doc.version_id}`} target="_blank" rel="noopener">Open</ActionAnchor> : <Fact icon="frozen">Not open to you</Fact>}
                </li>
              );
            })}
          </ul>
        </Section>
      ) : null}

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
