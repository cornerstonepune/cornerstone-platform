import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { KindTile } from "@/components/kind-tile";
import Link from "@/components/link";
import { StatusChip } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import { requireStaff } from "@/lib/auth";
import { commonWords, searchItems } from "@/lib/catalogue-data";
import { catalogueAt, countOf, groupName, needsFirst, NEEDS, NEEDS_VALUE, type Group, type Item } from "@/lib/catalogue-words";
import { myRights } from "@/lib/rights";
import { stockCampuses } from "@/lib/stock-access";
import type { Column } from "@/lib/ux-rules";
import { CategoryForm } from "./category-form";
import { TeachWord } from "./teach-word";

// The Catalogue (CP-84b, specs/CP-84b/spec.md): the one list of materials, every item under its category with the ones that need a category first, a search, and each
// item's unit and approved words. A coordinator or above changes an item's category and teaches a word its category (every uncategorised item ending in it takes it);
// everyone else reads the same list. The engine says who may and which items match; ten items of a group at a time, the rest behind "Show all".
type Q = { q?: string; category?: string; page?: string; all?: string };
const PURPOSE = "Every material the school uses, by category.";
const LIMIT = 10;
/** Rows the one list shows before "Show all" (a list stays under two and a half screens). */
const FIRST = 12;

function Heading({ group, count }: { group: Group; count: number }) {
  return (
    <h2 className="flex flex-wrap items-center gap-[var(--space-2)] font-semibold" data-group-heading>
      {group.category === null ? (
        <StatusChip state="toConfirm" words="needs a category" compact />
      ) : (
        <>
          <KindTile kind="activity" icon="materials" />
          {group.category}
        </>
      )}
      <span className="b-muted b-label b-num">
        {count.toLocaleString("en-IN")} {count === 1 ? "item" : "items"}
      </span>
    </h2>
  );
}

export default async function CataloguePage({ searchParams }: { searchParams: Promise<Q> }) {
  const me = await requireStaff();
  const q = await searchParams;
  const asked = (q.q ?? "").trim();
  const [got, stores, rights] = await Promise.all([searchItems(me.email, asked), stockCampuses(me.email), myRights()]);
  const keeps = rights.includes("stock") && !!stores?.length;
  if (!got.ok)
    return (
      <Screen stage="" title="Catalogue" purpose={PURPOSE} next={{ href: "/setup", label: "Setup" }}>
        <EmptyState>{got.words}</EmptyState>
      </Screen>
    );
  const { can, categories } = got.value;
  const groups = needsFirst(got.value.groups);
  const chosen = q.category === NEEDS_VALUE ? null : q.category && categories.includes(q.category) ? q.category : undefined;
  const shown = chosen === undefined ? groups : groups.filter((g) => g.category === chosen);
  const words = can.categorise ? await commonWords(me.email) : null;
  const needs = groups.find((g) => g.category === null)?.items.length ?? 0;
  const columns = (): Column<Item>[] => [
    { key: "name", label: "Item", value: (i) => i.name, cell: (i) => <b className="[overflow-wrap:anywhere]">{i.name}</b> },
    { key: "unit", label: "Unit", width: "7rem", value: (i) => i.unit },
    { key: "words", label: "Approved words", width: "14rem", value: (i) => i.aliases.join(", ") },
    can.categorise
      ? { key: "category", label: "Category", width: "28rem", keep: true, line: true, value: (i: Item) => i.category ?? NEEDS, cell: (i: Item) => <CategoryForm code={i.code} name={i.name} current={i.category} categories={categories} /> }
      : { key: "category", label: "Category", width: "14rem", value: (i: Item) => i.category ?? NEEDS, cell: (i: Item) => (i.category ? i.category : <StatusChip state="toConfirm" words="needs a category" compact />) },
  ];
  const page = Math.max(1, Number(q.page) || 1);
  const one = shown.flatMap((g) => g.items);
  const oneShown = q.all === "1" ? one : one.slice(0, FIRST);
  return (
    <Screen
      stage=""
      title="Catalogue"
      purpose={PURPOSE}
      next={{ href: "/setup", label: "Setup" }}
      action={
        can.categorise || keeps ? (
          <>
            {/* the list says what the school uses; how much is left is Stock's to say (ADR 0293, 24 Dec) */}
            {keeps ? <Link href="/stock" className="btn secondary">What is running out</Link> : null}
            {can.categorise ? <ActionLink kind="upload" href="/setup/catalogue/upload">Upload items (.csv)</ActionLink> : null}
          </>
        ) : undefined
      }
    >
      <FilterBar
        action="/setup/catalogue"
        filters={[]}
        segments={{
          name: "category", label: "Category", value: q.category && (q.category === NEEDS_VALUE || chosen) ? q.category : "",
          all: { value: "", label: asked ? "Everything found" : "Every item", count: countOf(groups) },
          options: [
            ...(needs ? [{ value: NEEDS_VALUE, label: NEEDS, count: needs, state: "wait" as const }] : []),
            ...groups.filter((g) => g.category !== null).map((g) => ({ value: g.category as string, label: g.category as string, count: g.items.length })),
          ],
        }}
        search={{ name: "q", value: asked || undefined, placeholder: "Find an item", label: "Find an item" }}
        wrap
      />
      {words?.ok && words.value.length ? <TeachWord words={words.value} categories={categories} /> : null}
      {!groups.length ? <EmptyState>{asked ? "No item has those words." : "The catalogue has no items yet."}</EmptyState> : null}
      {groups.length && !shown.length ? <EmptyState>No item is in that category.</EmptyState> : null}
      {asked ? shown.map((g) => {
        // a search keeps the items under their category, the one that needs a category first
        const only = chosen !== undefined;
        const rows = only ? g.items : g.items.slice(0, LIMIT);
        return (
          <section key={g.category ?? NEEDS_VALUE} aria-label={groupName(g.category)} data-group={groupName(g.category)} className="grid gap-[var(--space-2)]">
            <Heading group={g} count={g.items.length} />
            <DataTable
              label={groupName(g.category)}
              columns={columns()}
              rows={rows}
              rowKey={(i) => i.code}
              limit={LIMIT}
              more={{ page: only ? page : 1, href: (n: number) => catalogueAt({ q: asked, category: g.category ?? NEEDS_VALUE, page: n }) }}
            />
            {!only && g.items.length > LIMIT ? (
              <p className="b-label">
                <span className="b-muted b-num">{(g.items.length - LIMIT).toLocaleString("en-IN")} more</span>
                {" · "}
                <Link href={catalogueAt({ q: asked, category: g.category ?? NEEDS_VALUE })}>Show all →</Link>
              </p>
            ) : null}
          </section>
        );
      }) : one.length ? (
        // no search: ONE list, the items that need a category first, the tags above it filter it
        <section aria-label={chosen === undefined ? "Every item" : groupName(chosen)} data-group={chosen === undefined ? undefined : groupName(chosen)} className="grid gap-[var(--space-2)]">
          <DataTable label={chosen === undefined ? "Every item" : groupName(chosen)} columns={columns()} rows={oneShown} rowKey={(i) => i.code} limit={one.length} wide more={{ page: 1, href: () => catalogueAt({ category: q.category }) }} />
          {oneShown.length < one.length ? (
            <p className="b-label">
              <span className="b-muted b-num">{(one.length - oneShown.length).toLocaleString("en-IN")} more</span>
              {" · "}
              <Link href={`${catalogueAt({ category: q.category })}${q.category ? "&" : "?"}all=1`} data-show-all>Show all {one.length.toLocaleString("en-IN")}</Link>
            </p>
          ) : null}
        </section>
      ) : null}
    </Screen>
  );
}
