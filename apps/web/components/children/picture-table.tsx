import Link from "@/components/link";
import { DataTable } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { ActionButton } from "@/components/ui/action";
import { StatusChip } from "@/components/status-chip";
import type { Card } from "@/lib/class-picture";
import type { Column } from "@/lib/ux-rules";

// The class picture as one grid (ADR 0213, P3 and P4): a row per child in Sr. No. order, where each stands on the skill chosen (or the
// state that most needs the educator on every skill), the row opening the child in the panel. Ticked children go to the maker as one
// paper for them, made for this class (a GET to the Assessments page, as checkHref writes it).
export function PictureTable({ cards, section, href, chosen, shown }: { cards: readonly Card[]; section: string; href: (c: Card) => string; chosen?: string; shown: string }) {
  const columns: Column<Card>[] = [
    {
      key: "child",
      label: "Child",
      keep: true,
      width: "11rem",
      value: (c) => c.first,
      cell: (c) => <EntityLink kind="child" id={c.id}>{c.first}</EntityLink>,
    },
    { key: "no", label: "Sr. No.", phone: false, num: true, width: "5rem", value: (c) => c.roll },
    {
      key: "state",
      label: `On ${shown}`,
      keep: true,
      status: true,
      width: "16rem",
      tip: "Secure: right again and again. Practising: right sometimes. Needs help: mostly not yet. Not seen yet: no answer or note on it.",
      value: (c) => c.words,
      // needs help is a child's amber standing (its own mark), never red (lib/state-scale.ts)
      cell: (c) => <StatusChip state={c.state === "needsHelp" ? "standingAmber" : c.state} words={c.words} />,
    },
  ];
  return (
    <DataTable<Card>
      label={`${section} on ${shown}, by Sr. No.`}
      columns={columns}
      rows={cards}
      rowKey={(c) => c.roll}
      more={{ page: 1, href: () => "" }}
      limit={cards.length}
      selected={(c) => c.roll === chosen}
      actions={(c) => (
        <Link href={href(c)} className="btn secondary" data-open-key={`child:${c.roll}`} aria-label={`Details of ${c.first}`}>
          Details
        </Link>
      )}
      actionsWidth="7rem"
      tableClass="words"
      extras={{ attrs: (c) => ({ "data-roll": c.roll, "data-scale": c.state }) }}
      select={{
        form: "picture-pick",
        name: "c",
        value: (c) => c.id,
        label: (c) => `${c.roll} ${c.first}`,
        noun: ["child", "children"],
        actions: (
          <>
            {Object.entries({ make: "each", class: section, picked: "1", of: section, kind: "assessment", way: "each" }).map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
            <ActionButton kind="make" small formAction="/children/assessments" formMethod="get">
              Make a paper for them
            </ActionButton>
          </>
        ),
      }}
    />
  );
}

