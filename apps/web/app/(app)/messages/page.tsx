// /messages (ADR 0243): tell families something by their Home page, email and WhatsApp, from one place. Write and pick who it is for (the
// count follows every pick); keep it as a draft; send yourself the test; a founder (Owner) approves; the engine sends a few each minute.
// Below, every message with how far it got. Staff without the right `notices` are shown NotYours.
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/parts";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { NotYours } from "@/components/not-yours";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";
import { Composer } from "./composer";
import { choices, isOwner, messages, type Message } from "./data";
import { ApproveStep, StopStep, TestStep } from "./row-actions";

const NUMBER = "+91 91563 78364";
const WAY: Record<string, string> = { home: "Home page", email: "Email", whatsapp: "WhatsApp" };

/** Where a draft stands, in words: what it waits on next. */
function next(m: Message): string {
  if (m.channels.includes("whatsapp")) {
    if (m.template_state === "rejected") return `Meta refused the WhatsApp words${m.template_reason ? `: ${m.template_reason}` : ""}. Write it again.`;
    if (m.template_state !== "approved") return "Waiting for Meta to approve the WhatsApp words (minutes, up to a day).";
  }
  if (!m.tested_at) return "Send yourself the test.";
  return "Tested. A founder approves it.";
}

export default async function Messages() {
  const me = await requireStaff();
  if (!(await requireRight("notices"))) return <NotYours what="Messages" right />;
  const [rows, ch, owner] = await Promise.all([messages(), choices(), me.id ? isOwner(me.id) : Promise.resolve(false)]);
  const drafts = rows.filter((m) => m.state === "draft");
  const done = rows.filter((m) => m.state !== "draft");
  const draftCols: Column<Message>[] = [
    { key: "day", label: "Written", keep: true, width: "8rem", value: (m) => m.created_at, cell: (m) => <span className="whitespace-nowrap">{dateWords(m.created_at.slice(0, 10))}</span> },
    { key: "title", label: "Title", keep: true, value: (m) => m.title },
    { key: "ways", label: "By", width: "12rem", value: (m) => m.channels.map((c) => WAY[c]).join(", ") },
    { key: "next", label: "Next", keep: true, value: (m) => next(m) },
    {
      key: "do",
      label: "Do",
      keep: true,
      width: "20rem",
      value: () => "",
      cell: (m) => (
        <span className="inline-flex flex-wrap gap-[var(--space-1)]">
          {m.template_state !== "rejected" ? <TestStep id={m.id} email={me.email} ways={m.channels} /> : null}
          {owner && m.tested_at && (!m.channels.includes("whatsapp") || m.template_state === "approved") ? (
            <ApproveStep id={m.id} said={`"${m.title}" goes by ${m.channels.map((c) => WAY[c]).join(", ")} to the families picked when it was written.`} />
          ) : null}
          <StopStep id={m.id} />
        </span>
      ),
    },
  ];
  const sentCols: Column<Message>[] = [
    { key: "day", label: "Sent", keep: true, width: "8rem", value: (m) => m.approved_at ?? m.created_at, cell: (m) => <span className="whitespace-nowrap">{dateWords((m.approved_at ?? m.created_at).slice(0, 10))}</span> },
    { key: "title", label: "Title", keep: true, value: (m) => m.title },
    { key: "families", label: "Families", width: "6rem", num: true, value: (m) => m.families },
    { key: "email", label: "Email sent", width: "7rem", num: true, value: (m) => m.email_sent, cell: (m) => (m.email_all ? `${m.email_sent} / ${m.email_all}` : "—") },
    { key: "whatsapp", label: "WhatsApp sent", width: "8rem", num: true, value: (m) => m.whatsapp_sent, cell: (m) => (m.whatsapp_all ? `${m.whatsapp_sent} / ${m.whatsapp_all}` : "—") },
    { key: "failed", label: "Failed", width: "5rem", num: true, value: (m) => m.failed, tone: (m) => (m.failed ? "act" : null) },
    {
      key: "state",
      label: "State",
      width: "9rem",
      status: true,
      keep: true,
      value: (m) => m.state,
      cell: (m) =>
        m.state === "sending" ? <StatusChip state="notYet" words={`sending · ${m.queued} waiting`} compact /> : m.state === "sent" ? <StatusChip state="approved" words="sent" compact /> : <StatusChip state="stopped" words="stopped" compact />,
    },
    { key: "stop", label: "Stop", width: "6rem", keep: true, value: (m) => (m.state === "sending" ? "Stop" : ""), cell: (m) => (m.state === "sending" ? <StopStep id={m.id} /> : null) },
  ];
  return (
    <Screen stage="Parents" title="Messages" purpose="Tell families something on their Home page, by email and on WhatsApp. Every message is logged against each family." next={null}>
      <Section title="Write a message" why="Each pick narrows who gets it. Nothing is sent until you have tested it and a founder approves." label="Write a message">
        <Composer choices={ch} number={NUMBER} />
      </Section>
      <Section title="Drafts" id="drafts" count={drafts.length} why="Test it, then a founder approves. A draft never changes: to change a word, write it again." label="Drafts">
        {drafts.length ? <DataTable label="Drafts" columns={draftCols} rows={drafts} rowKey={(m) => m.id} limit={drafts.length} more={{ page: 1, href: () => "/messages" }} /> : <EmptyState>No draft. Write a message above and keep it as a draft.</EmptyState>}
        {drafts.length && !owner ? <Notice tone="neem">Only a founder (Owner) can approve a message to parents.</Notice> : null}
      </Section>
      <Section title="Sent" count={done.length} why="Newest first. Email and WhatsApp go a few each minute; refresh to see them count up." label="Sent">
        {done.length ? <DataTable label="Sent" columns={sentCols} rows={done} rowKey={(m) => m.id} limit={done.length} more={{ page: 1, href: () => "/messages" }} /> : <EmptyState>Nothing sent yet.</EmptyState>}
      </Section>
    </Screen>
  );
}
