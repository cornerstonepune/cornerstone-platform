import { many } from "@/lib/needs-you";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DataTable, type Folds } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import { DetailPanel } from "@/components/detail-panel";
import { Tip } from "@/components/tip";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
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

// a case's standing as a tinted cell (Column.tone): on its level is right, across levels says nothing is wrong, the rest wait on the team
const TONE = { "on its level": "ok", "across levels": null, "away from its level": "wait", "on no worksheet": "act" } as const;

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/worksheets/taxonomy";

export default async function WorksheetsByTaxonomy({ searchParams }: Props) {
  await needRight("assessments");
  await requireStaff();
  const q = await searchParams;
  const [all, outside] = await deadline(Promise.all([taxonomyMap(), worksheetsOutsideTaxonomy()]));
  const ch = q.ch && q.ch in CHAPTERS ? q.ch : "2";
  const tally = (s: string) => all.filter((c) => standing(c) === s).length;
  const inChapter = (c: TaxonomyCase) => c.section.split(".")[0] === ch;
  const shown = all.filter(inChapter);
  const sections = [...new Set(shown.map((c) => c.section))];
  const folds: Folds<TaxonomyCase> = sections.map((s, i) => {
    const rows = shown.filter((c) => c.section === s);
    return {
      key: s,
      // the chapter's first section open, the rest one press away: a chapter runs to a hundred cases
      open: i === 0,
      rows,
      head: (
        <span className="flex flex-wrap items-baseline gap-[var(--space-2)]" data-section={s}>
          <h3 className="m-0 text-[length:var(--text-body)] font-semibold">
            §{s} · {rows[0].section_name}
          </h3>
          <span className="text-[var(--ink-muted)]">{many(rows.length, "case")}</span>
        </span>
      ),
    };
  });
  const columns: Column<TaxonomyCase>[] = [
    { key: "case", label: "Case", width: "7rem", value: (c) => c.code },
    {
      key: "what",
      label: "What it tests",
      value: (c) => c.label,
      cell: (c) => (
        <>
          {c.label}
          {c.example_text ? <span className="block text-[length:var(--text-secondary)] text-[var(--ink-muted)]">{c.example_text}</span> : null}
        </>
      ),
    },
    { key: "standing", label: "Standing", width: "11rem", value: (c) => standing(c), tone: (c) => TONE[standing(c)] },
    {
      key: "set",
      label: "Set at",
      keep: true,
      value: (c) => c.set_at.length,
      cell: (c) =>
        c.set_at.length === 0 ? (
          <span className="text-[var(--ink-muted)]">No one level</span>
        ) : (
          c.set_at.map((p) => (
            <span key={`${p.set}-${p.level}`} className="block">
              <Link href={`/setup/skill-sets/${p.set}?level=${p.level}#worksheets`}>{p.name}</Link> · {p.level}
            </span>
          ))
        ),
    },
    {
      key: "held",
      label: "On worksheets",
      keep: true,
      value: (c) => c.held.length,
      cell: (c) => (
        <>
          {c.held.length === 0 ? <span>None yet</span> : null}
          {c.held.slice(0, 3).map((h) => (
            <HeldAt key={`${h.set}-${h.level}`} h={h} />
          ))}
          {c.held.length > 3 ? (
            <details>
              <summary className="cursor-pointer text-[var(--ink-muted)]">{many(c.held.length - 3, "more level")}</summary>
              {c.held.slice(3).map((h) => (
                <HeldAt key={`${h.set}-${h.level}`} h={h} />
              ))}
            </details>
          ) : null}
        </>
      ),
      tone: (c) => (c.held.length === 0 ? "act" : null),
    },
  ];

  return (
    <Screen
      stage="Question bank · worksheets by case"
      title="Worksheets by case"
      purpose="Each addition and subtraction case the team listed: the level it is set at, and the worksheets that hold it."
      details={{ href: "/worksheets#library", label: "Worksheets by skill and level" }}
      next={null}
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
      />
      <p className="flex flex-wrap items-center gap-[var(--space-3)] text-[length:var(--text-secondary)] text-[var(--ink-muted)]">
        <span>
          Across levels{" "}
          <Tip term="across levels">
            A pattern (the order of the numbers, how a regrouping falls) that questions at many levels show, so no one level owns it.
          </Tip>
        </span>
        <span>
          Case <Tip term="case">Which case a question is, is measured from its numbers by the engine, never typed.</Tip>
        </span>
      </p>
      <DataTable label={`Cases in §${ch} ${CHAPTERS[ch]}`} columns={columns} rows={shown} folds={folds} rowKey={(c) => c.code} wide />
    </Screen>
  );
}

function HeldAt({ h }: { h: Held }) {
  return (
    <span className="block">
      <Link href={`/setup/skill-sets/${h.set}`}>
        {h.name} · {h.level}
      </Link>{" "}
      <span className="text-[var(--ink-muted)]">
        ({many(h.questions, "question")} on {many(h.worksheets, "worksheet")}:
      </span>{" "}
      {h.codes.map((code) => (
        <Link key={code} href={`/worksheets/${code}`} className="mr-1 inline-block tabular-nums whitespace-nowrap">
          {code}
        </Link>
      ))}
      {h.worksheets > h.codes.length ? <span className="text-[var(--ink-muted)]">…</span> : null}
      <span className="text-[var(--ink-muted)]">)</span>
    </span>
  );
}
