import { NotYours } from "@/components/not-yours";
import { requireRight } from "@/lib/rights";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import PlaceLink from "@/components/place-link";
import { Section } from "@/components/section";
import { DetailPanel, parseOpen } from "@/components/detail-panel";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { StatusChip } from "@/components/status-chip";
import { myClaims } from "@/lib/money-claims";
import { dayWords } from "@/lib/money-queue";
import { rupees } from "@/lib/money-format";
import { classLabels, history, onHand } from "@/lib/stock-data";
import { qty, stockAt, WORD_STATE, type StockItem } from "@/lib/stock-words";
import type { Column } from "@/lib/ux-rules";
import { requireStaff } from "@/lib/auth";
import { keeper } from "./gate";
import { itemPanel } from "./item-panel";
import { StockInAny } from "./stock-in-any";

// Stock, On hand (CP-82, specs/CP-82/spec.md): what the campus's store holds, the items below their minimum first, each with its word. An item opens in the panel
// beside the list (`?open=item:<code>`): its history in words and what a keeper does to it (stock in, hand out, set the minimum, write off). The engine says
// every number and every word. One grid, the low items first; it scrolls, never pages (ADR 0213 item 12).
type Q = { campus?: string; open?: string; q?: string; page?: string };
const PURPOSE = "What the store holds, and what is running low.";

export default async function OnHand({ searchParams }: { searchParams: Promise<Q> }) {
  const q = await searchParams;
  const me = await requireStaff();
  if (!(await requireRight("stock"))) return <NotYours what="Stock" right />;
  const k = await keeper(me, "On hand", PURPOSE, q.campus);
  if ("refused" in k) return k.refused;
  const got = await onHand(k.me.email, k.campus);
  if (!got.ok)
    return (
      <Screen stage="Stock" title="On hand" purpose={PURPOSE} next={{ href: "/stock/buy", label: "Buy list" }}>
        <EmptyState>{got.words}</EmptyState>
      </Screen>
    );
  const asked = (q.q ?? "").trim().toLowerCase();
  const items = got.value.items.filter((i) => !asked || `${i.name} ${i.code}`.toLowerCase().includes(asked));
  const chosen = parseOpen(q.open);
  const opened = chosen?.kind === "item" ? got.value.items.find((i) => i.code === chosen.id) : undefined;
  const [moves, classes, claims] = await Promise.all([opened ? history(k.me.email, k.campus, opened.code) : null, opened ? classLabels(k.campus) : [], myClaims(k.me)]);
  const keep = { campus: k.kept.length > 1 ? k.campus : undefined, q: asked ? q.q : undefined };
  const count = (w: StockItem["word"]) => got.value.items.filter((i) => i.word === w).length;
  const stats = [
    { id: "items", n: got.value.items.length, line: "items" },
    { id: "low", n: count("low"), line: "low", tone: "wait" as const },
    { id: "none", n: count("none"), line: "none", tone: "act" as const },
    { id: "count", n: count("count it"), line: "to count", tone: "wait" as const },
  ].filter((s) => s.n > 0);
  const columns: Column<StockItem>[] = [
    {
      key: "item", width: "16rem", label: "Item", keep: true, value: (it) => it.name,
      cell: (it) => <PlaceLink href={stockAt("/stock", { ...keep, open: `item:${it.code}` })} scroll={false} data-open-key={`item:${it.code}`}>{it.name}</PlaceLink>,
    },
    { key: "word", width: "9rem", label: "State", keep: true, value: (it) => it.word, cell: (it) => <StatusChip state={WORD_STATE[it.word]} words={it.word} compact /> },
    { key: "on", width: "8rem", label: "On hand", keep: true, num: true, lead: true, value: (it) => it.on_hand, cell: (it) => <span data-on-hand>{qty(it.on_hand)} {it.unit}</span> },
    { key: "min", width: "8rem", label: "Minimum", keep: true, num: true, value: (it) => it.minimum, cell: (it) => (it.minimum === null ? <span className="text-[var(--ink-muted)]">None set</span> : `${qty(it.minimum)} ${it.unit}`) },
  ];
  const claimOptions = (claims ?? []).filter((c) => c.status !== "withdrawn" && c.status !== "voided").slice(0, 25).map((c) => ({ id: c.id, label: `${c.vendor} · ${rupees(c.amount)} · ${dayWords(c.spent_on)}` }));
  return (
    <Screen
      stage="Stock"
      title="On hand"
      purpose={PURPOSE}
      next={{ href: "/stock/buy", label: "Buy list" }}
      // an empty store has nothing to put in a side panel: none is drawn, so no empty row doubles the gap above the list
      panel={!stats.length && !opened ? undefined : <DetailPanel open={opened ? itemPanel({ item: opened, campus: k.campus, kept: k.kept, moves: moves && moves.ok ? moves.value.moves : null, classes, claims: claimOptions, reasons: k.reasons.writeoff, q: keep.q }) : null} summary={{ title: "On hand", stats }} />}
    >
      {k.kept.length > 1 || got.value.items.length > 6 ? (
        <FilterBar
          action="/stock"
          filters={k.kept.length > 1 ? [{ name: "campus", label: "Campus", value: k.campus, required: true, all: "", options: k.kept.map((c) => [c, c] as const) }] : []}
          search={{ name: "q", value: q.q, placeholder: "Find an item", label: "Find an item" }}
        />
      ) : null}
      <StockInAny campus={k.campus} claims={claimOptions} />
      {!got.value.items.length ? <EmptyState>Nothing is in the store yet.</EmptyState> : null}
      {got.value.items.length && !items.length ? <EmptyState>No item has that name.</EmptyState> : null}
      {items.length ? (
        <Section label="On hand" title="In the store" count={items.length === 1 ? "1 item" : `${items.length} items`}>
          <div data-items>
            <DataTable
              label="On hand"
              columns={columns}
              rows={items}
              rowKey={(it) => it.code}
              limit={items.length}
              more={{ page: 1, href: () => stockAt("/stock", keep) }}
              selected={(it) => it.code === opened?.code}
              tone={(it) => (it.word === "none" ? "act" : it.word === "low" || it.word === "count it" ? "wait" : undefined)}
              extras={{ attrs: (it) => ({ "data-item": it.code, "data-word": it.word }) }}
            />
          </div>
        </Section>
      ) : null}
    </Screen>
  );
}
