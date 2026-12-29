import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { NotYours } from "@/components/not-yours";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { levelState, levelWords } from "@/lib/tickets";
import type { Column } from "@/lib/ux-rules";
import { recentChanges, levels, roleChoices, types, type Change, type Level, type TType } from "./data";
import { LevelEditor, TypeEditor } from "./editors";

// Setup › Tickets (SO-ticket-setup, ADR 0233): the school's four levels and its ticket types. A level says how long a parent may wait, on
// which clock, who owns the ticket, who is told when it is late and how often, and when a quiet low ticket closes itself; a type says which
// level a ticket starts at. Both are rows the school edits here (never code): an edit opens its fields, asks to confirm, and is kept in the
// change log. Only someone holding the setup right opens this page, and each save checks it again.
const HOURS = (m: number) => (m % 1440 === 0 && m >= 1440 ? `${m / 1440} d` : m % 60 === 0 && m >= 60 ? `${m / 60} h` : `${m} min`);

export default async function TicketSetup() {
  await requireStaff();
  if (!(await requireRight("setup"))) return <NotYours what="Tickets setup" right />;
  const [lv, ty, roles, changed] = await Promise.all([levels(), types(), roleChoices(), recentChanges()]);
  const role = (c: string | null) => (c ? (roles.find((r) => r.code === c)?.label ?? c) : "Class educators");
  const groups = [...new Set(ty.map((t) => t.group_label))];

  // every column a fixed width that fits 1440: two free columns ran the table 242 px past its card (layout sweep 17 Dec, ADR 0251)
  const levelCols: Column<Level>[] = [
    { key: "level", label: "Level", width: "10rem", keep: true, status: true, value: (l) => levelWords(l.level, l.label), cell: (l) => <StatusChip state={levelState(l.level)} words={levelWords(l.level, l.label)} compact /> },
    { key: "reply", label: "Reply within", width: "7.5rem", keep: true, num: true, value: (l) => HOURS(l.reply_minutes), cell: (l) => <span className="whitespace-nowrap">{HOURS(l.reply_minutes)}</span> },
    { key: "clock", label: "Clock", width: "7rem", keep: true, value: (l) => (l.clock === "always" ? "Always" : "School hours") },
    { key: "owner", label: "Owner", width: "9rem", keep: true, value: (l) => role(l.owner_role) },
    { key: "tell", label: "Told when late", width: "10rem", keep: true, value: (l) => (l.escalate_roles.length ? l.escalate_roles.map(role).join(", ") : "Nobody") },
    { key: "repeat", label: "Repeat every", width: "7.5rem", keep: true, num: true, value: (l) => (l.repeat_minutes ? HOURS(l.repeat_minutes) : "Never"), cell: (l) => <span className="whitespace-nowrap">{l.repeat_minutes ? HOURS(l.repeat_minutes) : "Never"}</span> },
    { key: "most", label: "Reminders", width: "7rem", keep: true, num: true, value: (l) => (l.repeat_minutes ? String(l.max_reminders) : "1") },
    { key: "close", label: "Closes after", width: "7rem", keep: true, num: true, value: (l) => (l.auto_close_days ? `${l.auto_close_days} d` : "Never"), cell: (l) => <span className="whitespace-nowrap">{l.auto_close_days ? `${l.auto_close_days} d` : "Never"}</span> },
    { key: "edit", label: "", width: "6.5rem", keep: true, value: () => "", cell: (l) => <LevelEditor level={l} roles={roles} /> },
  ];
  const levelOf = new Map(lv.map((l) => [l.level, l.label]));
  // cut 176 px (20 Dec): the types table ran 170 px past its 1302 px card on the staging sweep (ADR 0251)
  const typeCols: Column<TType>[] = [
    { key: "group", label: "Group", width: "7.5rem", keep: true, value: (t) => t.group_label },
    { key: "type", label: "Type", keep: true, value: (t) => t.label, cell: (t) => <span title={t.example ?? undefined}>{t.label}</span> },
    { key: "level", label: "Starts at", width: "9.5rem", keep: true, status: true, value: (t) => levelWords(t.level, levelOf.get(t.level) ?? ""), cell: (t) => <StatusChip state={levelState(t.level)} words={levelWords(t.level, levelOf.get(t.level) ?? "")} compact /> },
    { key: "owner", label: "Owner", width: "7.5rem", keep: true, value: (t) => (t.owner_role ? role(t.owner_role) : "As its level"), cell: (t) => (t.owner_role ? role(t.owner_role) : <span className="b-muted">As its level</span>) },
    { key: "tell", label: "Told when late", width: "8.5rem", keep: true, value: (t) => (t.escalate_roles ? (t.escalate_roles.length ? t.escalate_roles.map(role).join(", ") : "Nobody") : "As its level"), cell: (t) => (t.escalate_roles ? (t.escalate_roles.length ? t.escalate_roles.map(role).join(", ") : "Nobody") : <span className="b-muted">As its level</span>) },
    { key: "class", label: "Class sees", width: "6rem", keep: true, value: (t) => (t.class_sees ? "Yes" : "No") },
    { key: "words", label: "Sorting words", width: "6.5rem", keep: true, num: true, value: (t) => (t.words.length ? String(t.words.length) : "None") },
    { key: "state", label: "State", width: "6.5rem", keep: true, status: true, value: (t) => (t.active ? "in use" : "stopped"), cell: (t) => <StatusChip state={t.active ? "inUse" : "stopped"} compact /> },
    { key: "edit", label: "", width: "5.5rem", keep: true, value: () => "", cell: (t) => <TypeEditor type={t} groups={groups} /> },
  ];
  const changeCols: Column<Change>[] = [
    { key: "when", label: "When", width: "11rem", keep: true, value: (c) => c.when, cell: (c) => <span className="whitespace-nowrap">{c.when}</span> },
    { key: "who", label: "Who", width: "10rem", keep: true, value: (c) => c.who, cell: (c) => (c.who === "The school" ? c.who : <EntityLink kind="staff" id={null}>{c.who}</EntityLink>) },
    { key: "what", label: "What changed", keep: true, value: (c) => c.what },
    { key: "why", label: "Why", value: (c) => c.reason },
  ];

  return (
    <Screen stage="" title="Ticket levels and types" purpose="A level sets how long a parent waits and who hears when late; a type sets the level, the owner and whether the class sees it.">
      <Section title="Levels" count={lv.length} why="Level 4 is the most urgent. A change applies to tickets opened from then on." label="Levels">
        {lv.length ? <DataTable label="Ticket levels" columns={levelCols} rows={lv} rowKey={(l) => String(l.level)} limit={lv.length} wide /> : <EmptyState>This school has no ticket levels yet.</EmptyState>}
      </Section>
      <Section title="Types" count={ty.length} why="What a parent's message is about, read from 5,446 parent conversations. The most serious type whose words match a message wins. Stopping a type keeps the tickets that already have it." label="Types" aside={<TypeEditor groups={groups} />}>
        {ty.length ? <DataTable label="Ticket types" columns={typeCols} rows={ty} rowKey={(t) => t.code} limit={ty.length} wide /> : <EmptyState>No ticket types yet. Add the first one.</EmptyState>}
      </Section>
      <Section title="Changed lately" count={changed.length} why="Every change to a level or a type, with who made it and why." label="Changes">
        {changed.length ? <DataTable label="Changes to ticket levels and types" columns={changeCols} rows={changed} rowKey={(c) => c.id} limit={changed.length} wide /> : <EmptyState>Nothing has been changed yet.</EmptyState>}
      </Section>
    </Screen>
  );
}
