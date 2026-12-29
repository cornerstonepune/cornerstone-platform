import { Screen } from "@/components/app-frame";
import { CueRow, Fact } from "@/components/cue";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { NotYours } from "@/components/not-yours";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { financeSetup, mayFinance, splitWords, type BusinessRow, type Change, type Entity, type SwitchRow } from "./data";
import { bankOf, type Standing } from "../../fees/bank/founder";
import { BankEditor, BusinessEditor, EntityEditor, NumberEditor, SplitEditor, SwitchEditor } from "./editors";
import { BASES, BUSINESSES, ITEMS, MONTH, type Basis, type Item } from "./words";

// School setup › Finance setup (SO-finance-setup, ADR 0281): the founders' switches. A row an obligation, a column a legal entity: on or off, since
// when, what is coming, and its registration number; then which entity each business belongs to; then the entities; then who changed what.
// Only a founder opens it: the right, and the database's own rule behind it. Nothing in the console reads a switch yet.
export default async function FinanceSetup() {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return <NotYours what="Finance setup" right />;
  const { month, entities, businesses, switches, split, changes } = await financeSetup();
  const { accounts } = await bankOf();
  const at = (item: Item, e: Entity) => switches.find((s) => s.item === item && s.entity_id === e.id);
  const items = Object.keys(ITEMS) as Item[];
  const nameOf = (id: string | null) => entities.find((e) => e.id === id)?.name ?? "";
  const isOn = (e: Entity) => switches.filter((s) => s.entity_id === e.id && s.on).length;

  const state = (s: SwitchRow, e: Entity) => (
    <span className="flex flex-wrap items-center gap-[var(--space-2)]" data-state={`${s.item}:${e.name}`}>
      <StatusChip state={s.on ? "switchOn" : "switchOff"} compact />
      {s.on && s.since ? <Fact icon="week">since {MONTH(s.since)}</Fact> : null}
      {s.next_from ? <Fact icon="late">{s.next_on ? "on" : "off"} from {MONTH(s.next_from)}</Fact> : null}
      {s.on && !s.next_from ? <NumberEditor row={s} entity={e} month={month} /> : s.registration_no && (s.on || s.next_on) ? <Fact icon="form">{s.registration_no}</Fact> : null}
      <SwitchEditor row={s} entity={e} month={month} />
    </span>
  );
  const switchCols: Column<Item>[] = [
    { key: "item", label: "What", width: "24rem", keep: true, line: true, value: (i) => ITEMS[i].name, cell: (i) => <CueRow cue={ITEMS[i].cue} title={ITEMS[i].name}>{ITEMS[i].what}</CueRow> },
    ...entities.map((e): Column<Item> => ({ key: e.id, label: e.name, keep: true, line: true, value: (i) => (at(i, e)?.on ? "on" : "off"), cell: (i) => { const s = at(i, e); return s ? state(s, e) : null; } })),
  ];
  const businessCols: Column<BusinessRow>[] = [
    { key: "business", label: "Business", width: "24rem", keep: true, line: true, value: (b) => BUSINESSES[b.code].name, cell: (b) => <CueRow cue={BUSINESSES[b.code].cue} title={BUSINESSES[b.code].name}>{BUSINESSES[b.code].what}</CueRow> },
    { key: "entity", label: "Legal entity", keep: true, value: (b) => nameOf(b.entity_id), cell: (b) => (b.entity_id ? nameOf(b.entity_id) : <StatusChip state="waiting" words="choose one" compact />) },
    { key: "gst", label: "Under GST", width: "10rem", keep: true, value: (b) => (b.gst_taxable ? "Taxable" : "Not taxable") },
    { key: "edit", label: "", width: "7rem", keep: true, value: () => "", cell: (b) => <BusinessEditor row={b} entities={entities} /> },
  ];
  const splitOf = (b: Basis) => split.filter((s) => s.basis === b).sort((x, y) => y.from.localeCompare(x.from));
  const nowOf = (b: Basis) => splitOf(b).find((s) => s.from <= month) ?? null;
  const nextOf = (b: Basis) => splitOf(b).filter((s) => s.from > month).at(-1) ?? null;
  const splitCols: Column<Basis>[] = [
    { key: "basis", label: "What is shared", width: "24rem", keep: true, line: true, value: (b) => BASES[b].name, cell: (b) => <CueRow cue={BASES[b].cue} title={BASES[b].name}>{BASES[b].what}</CueRow> },
    { key: "by", label: "Split", width: "8rem", value: (b) => BASES[b].by },
    { key: "now", label: "Shares", keep: true, line: true, value: (b) => (nowOf(b) ? splitWords(nowOf(b)!) : ""), cell: (b) => { const n = nowOf(b), x = nextOf(b); return <>{n ? `${splitWords(n)}, since ${MONTH(n.from)}` : x ? null : <StatusChip state="waiting" words="not said" compact />}{x ? <span className="block">{splitWords(x)}, from {MONTH(x.from)}</span> : null}</>; } },
    { key: "edit", label: "", width: "9rem", keep: true, value: () => "", cell: (b) => <SplitEditor basis={b} now={nowOf(b) ?? nextOf(b)} month={month} /> },
  ];
  const entityCols: Column<Entity>[] = [
    { key: "name", label: "Legal entity", keep: true, line: true, value: (e) => e.name, cell: (e) => <CueRow cue="entity" title={e.name} /> },
    { key: "on", label: "Switches on", width: "9rem", keep: true, num: true, value: (e) => `${isOn(e)} of ${items.length}` },
    { key: "runs", label: "Runs", width: "20rem", keep: true, value: (e) => businesses.filter((b) => b.entity_id === e.id).map((b) => BUSINESSES[b.code].name).join(", ") || "Not said yet" },
    { key: "edit", label: "", width: "8rem", keep: true, value: () => "", cell: (e) => <EntityEditor entity={e} /> },
  ];
  const bankCols: Column<Standing>[] = [
    { key: "name", label: "Account", keep: true, line: true, value: (a) => a.name },
    { key: "last4", label: "Ends in", width: "8rem", keep: true, value: (a) => a.last4 },
    { key: "whose", label: "Legal entity", width: "20rem", keep: true, line: true, value: (a) => a.entity },
    { key: "edit", label: "", width: "9rem", keep: true, value: () => "", cell: (a) => <BankEditor account={a} entities={entities} /> },
  ];
  const changeCols: Column<Change>[] = [
    { key: "when", label: "When", width: "11rem", keep: true, value: (c) => c.when, cell: (c) => <span className="whitespace-nowrap">{c.when}</span> },
    { key: "who", label: "Who", width: "12rem", keep: true, value: (c) => c.who, cell: (c) => (c.who === "The school" ? c.who : <EntityLink kind="staff" id={null}>{c.who}</EntityLink>) },
    { key: "what", label: "What changed", keep: true, line: true, value: (c) => c.what },
    { key: "why", label: "Why", width: "18rem", value: (c) => c.why },
  ];

  return (
    <Screen
      stage="Money"
      title="Finance setup"
      purpose="Founders only. What each legal entity is registered for, and which entity each business belongs to. Every switch starts off."
      action={<EntityEditor />}
    >
      <Section title="Switches" why="A switch works from the month you choose; earlier months stay as they were." label="Switches">
        <DataTable label="Finance switches" columns={switchCols} rows={items} rowKey={(i) => i} limit={items.length} wide />
      </Section>
      <Section title="Businesses" count={businesses.length} why="The entity a fee or cost falls to when its contract, bill or bank account does not say." label="Businesses">
        <DataTable label="Businesses and their entity" columns={businessCols} rows={businesses} rowKey={(b) => b.code} limit={businesses.length} wide />
      </Section>
      <Section title="Shared costs" why="Rent, or a person, that serves more than one business. Until the shares are said, these costs stay in the Shared column of the profit and loss." label="Shared costs">
        <DataTable label="How shared costs are split" columns={splitCols} rows={Object.keys(BASES) as Basis[]} rowKey={(b) => b} limit={2} wide />
      </Section>
      <Section title="Legal entities" count={entities.length} label="Legal entities">
        {entities.length ? <DataTable label="Legal entities" columns={entityCols} rows={entities} rowKey={(e) => e.id} limit={entities.length} wide /> : <EmptyState>No legal entity yet. Add the first one.</EmptyState>}
      </Section>
      <Section id="banks" title="Bank accounts" count={accounts.length} why="A statement uploaded for one of these is read both ways and checked against the bank's own balance." label="Bank accounts">
        {accounts.length ? <DataTable label="Bank accounts" columns={bankCols} rows={accounts} rowKey={(a) => a.id} limit={accounts.length} wide /> : null}
        <div><BankEditor entities={entities} /></div>
      </Section>
      <Section title="Changed lately" count={changes.length} label="Changes">
        {changes.length ? <DataTable label="Changes to finance setup" columns={changeCols} rows={changes} rowKey={(c) => c.id} limit={changes.length} wide /> : <EmptyState>Nothing has been changed yet.</EmptyState>}
      </Section>
    </Screen>
  );
}
