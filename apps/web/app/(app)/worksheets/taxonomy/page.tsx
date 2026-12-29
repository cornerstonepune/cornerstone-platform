import { many } from "@/lib/needs-you";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import { DetailPanel } from "@/components/detail-panel";
import { Tip } from "@/components/tip";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { StatusChip } from "@/components/status-chip";
import { type Held, type TaxonomyCase, standing, taxonomyMap, worksheetsOutsideTaxonomy } from "@/lib/queries-taxonomy";
import { needRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";

// The worksheet library read by the school team's taxonomy (goals/s12-worksheets-by-taxonomy.yaml): each chapter a switch over one
// table, each section a group in it, each case a row with the document's example, the level the rules set it at, and the worksheets
// holding it (ADR 0213, batch B2: the kit's facts, segments and grid, nothing drawn in the page).

const CHAPTERS: Record<string, string> = {
  "2": "Addition",
  "3": "Subtraction",
  "4": "Lining up columns",
  "5": "Regrouping and exchange patterns",
  "6": "Missing numbers and digits",
  "7": "Equality and checking",
  "8": "Mental strategies",
  "9": "Estimation",
  "10": "Word problems",
  "11": "Finding the mistake",
};

// a case's standing as a chip (ADR 0279): on its level is right, across levels says nothing is wrong, the rest wait on the team
const STANDS = { "on its level": "right", "across levels": "notYet", "away from its level": "waiting", "on no worksheet": "toCheck" } as const;

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/worksheets/taxonomy";

// a case's row is tall (its levels and worksheets), so six a view keep a phone to its four screens (P6)
const TAXONOMY_ROWS = 6;

export default async function WorksheetsByTaxonomy({ searchParams }: Props) {
  await needRight("assessments");
  await requireStaff();
  const q = await searchParams;
  const [all, outside] = await deadline(Promise.all([taxonomyMap(), worksheetsOutsideTaxonomy()]));
  const ch = q.ch && q.ch in CHAPTERS ? q.ch : "2";
  const tally = (s: string) => all.filter((c) => standing(c) === s).length;
  const inChapter = (c: TaxonomyCase) => c.section.split(".")[0] === ch;
  const shown = all.filter(inChapter);
  // a section at a time, as tags with counts over the one table (Nimish 10 Dec: no group rows inside a table, no list that never ends)
  const sections = [...new Set(shown.map((c) => c.section))];
  const sec = q.sec && sections.includes(q.sec) ? q.sec : sections[0];
  const rows = shown.filter((c) => c.section === sec);
  const page = Math.max(1, Math.trunc(Number(q.page)) || 1);
  const at = (p: number) => `${HERE}?ch=${ch}${sec ? `&sec=${encodeURIComponent(sec)}` : ""}${p > 1 ? `&page=${p}` : ""}`;
  const columns: Column<TaxonomyCase>[] = [
    { key: "case", label: "Case", width: "7rem", value: (c) => c.code },
    {
      key: "what",
      label: "What it tests",
      value: (c) => c.label,
      cell: (c) => (
        <div>
          <div>{c.label}</div>
          {c.example_text ? <div className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">{c.example_text}</div> : null}
        </div>
      ),
    },
    { key: "standing", label: "Standing", width: "11rem", status: true, value: (c) => standing(c), cell: (c) => <StatusChip state={STANDS[standing(c)]} words={standing(c)} compact wrap /> },
    {
      key: "set",
      label: "Set at",
      keep: true,
      value: (c) => c.set_at.length,
      cell: (c) =>
        c.set_at.length === 0 ? (
          <span className="text-[var(--ink-muted)]">No one level</span>
        ) : (
          <div>
            {c.set_at.map((p) => (
              <div key={`${p.set}-${p.level}`}>
                <Link href={`/setup/skill-sets/${p.set}?level=${p.level}#worksheets`}>{p.name}</Link> · {p.level}
              </div>
            ))}
          </div>
        ),
    },
    {
      key: "held",
      label: "On worksheets",
      keep: true,
      value: (c) => c.held.length,
      cell: (c) => (
        <div>
          {c.held.length === 0 ? <div>None yet</div> : null}
          {c.held.slice(0, 3).map((h) => (
            <HeldAt key={`${h.set}-${h.level}`} h={h} />
          ))}
          {c.held.length > 3 ? (
            <div className="text-[var(--ink-muted)]" title={c.held.slice(3).map((h) => `${h.name} · ${h.level}`).join("; ")}>
              and {many(c.held.length - 3, "more level")}
            </div>
          ) : null}
        </div>
      ),
      tone: (c) => (c.held.length === 0 ? "act" : null),
    },
  ];

  return (
    <Screen
      stage="Question bank · worksheets by case"
      title="Worksheets by case"
      purpose="Each addition and subtraction case the team listed: the level it is set at, and the worksheets that hold it."
      action={
        <Link href="/library?view=skills" className="btn secondary">
          Worksheets by skill and level
        </Link>
      }
      next={{ href: "/setup/question-bank", label: "Back to the question bank" }}
      panel={
        <DetailPanel
          summary={{ title: "The cases", stats: [
            { id: "on", n: tally("on its level"), line: "cases on worksheets at their own level", tone: "ok" },
            { id: "across", n: tally("across levels"), line: "patterns across many levels" },
            { id: "away", n: tally("away from its level"), line: "only away from their level", tone: tally("away from its level") ? "wait" : undefined },
            { id: "none", n: tally("on no worksheet"), line: "on no worksheet", tone: tally("on no worksheet") ? "act" : undefined },
            { id: "outside", n: outside, line: "worksheets on no listed case" },
          ] }}
        />
      }
    >
      <FilterBar
        action={HERE}
        filters={[{ name: "ch", label: "Chapter", value: ch, all: "", required: true, options: Object.entries(CHAPTERS).map(([k, w]) => [k, `§${k} ${w}`] as const) }]}
        wrap
        segments={{ name: "sec", label: "Section", options: sections.map((x) => ({ value: x, label: `§${x} ${shown.find((c) => c.section === x)?.section_name ?? ""}`, count: shown.filter((c) => c.section === x).length })), value: sec }}
      />
      <p className="flex flex-wrap items-center gap-[var(--space-3)] text-[length:var(--text-secondary)] text-[var(--ink-muted)]">
        <span>
          Across levels{" "}
          <Tip term="across levels">
            A pattern (the order of the numbers, how a regrouping falls) that questions at many levels show, so no one level owns it.
          </Tip>
        </span>
        <span>
          Case <Tip term="case">Which case a question is, is measured from its numbers by the system, never typed.</Tip>
        </span>
      </p>
      <DataTable label={`Cases in §${ch} ${CHAPTERS[ch]}`} columns={columns} rows={rows} rowKey={(c) => c.code} extras={{ attrs: () => ({ "data-section": sec ?? "" }) }} more={{ page, href: at }} limit={TAXONOMY_ROWS} wide />
    </Screen>
  );
}

function HeldAt({ h }: { h: Held }) {
  // the level's worksheets are a tap away on its skill set's page; listing every code here ran to hundreds of links a screen (P6)
  return (
    <div>
      <Link href={`/setup/skill-sets/${h.set}?level=${h.level}#worksheets`}>
        {h.name} · {h.level}
      </Link>{" "}
      <span className="text-[var(--ink-muted)]">
        ({many(h.questions, "question")} on {many(h.worksheets, "worksheet")})
      </span>
    </div>
  );
}
