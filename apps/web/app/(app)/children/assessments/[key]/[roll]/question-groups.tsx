import { DataTable } from "@/components/data-table";
import { Fold } from "@/components/fold";
import { TABLE_ROW_LIMIT } from "@/lib/ux-rules";
import { Printed, type Q, type Review } from "./printed";
import { Tag } from "./tag";

type Row = Q & { n: number };
type Group = { key: string; skill: string; level: string; total: number; from: number; rows: Row[] };

/** The paper's questions by skill and level, in the paper's order; a group of more than ten in parts of ten, so no table is long. */
function groups(questions: Q[]): Group[] {
  const by = new Map<string, Row[]>();
  questions.forEach((q, i) => {
    const key = `${q.skill_set}|${q.level}`;
    by.set(key, [...(by.get(key) ?? []), { ...q, n: i + 1 }]);
  });
  return [...by].flatMap(([key, rows]) =>
    Array.from({ length: Math.ceil(rows.length / TABLE_ROW_LIMIT) }, (_, p) => ({
      key: `${key}|${p}`,
      skill: rows[0].skill ?? rows[0].skill_set,
      level: rows[0].level,
      total: rows.length,
      from: p * TABLE_ROW_LIMIT + 1,
      rows: rows.slice(p * TABLE_ROW_LIMIT, (p + 1) * TABLE_ROW_LIMIT),
    })),
  );
}

/** The paper's questions as it prints them, each with a tick to remove it while the paper may change. The first ten or so are open, the rest
 *  one press away ("Show them"); a ticked question in a closed group stays ticked. */
export function QuestionGroups({ r, here }: { r: Review; here: string }) {
  const editable = !r.why_not;
  const all = groups(r.questions);
  const open = (i: number) => i === 0 || all.slice(0, i + 1).reduce((n, g) => n + g.rows.length, 0) <= TABLE_ROW_LIMIT;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-[var(--space-1)]" role="group" aria-label="The paper's questions">
      {all.map((g, i) => (
        <Fold
          key={g.key}
          open={open(i)}
          summary={
            <span className="flex flex-wrap items-center gap-[var(--space-1)]">
              <Tag of="skill">{g.skill}</Tag> <Tag of="level">{g.level}</Tag>{" "}
              <span className="b-muted">
                {g.total} {g.total === 1 ? "question" : "questions"}
                {g.total > TABLE_ROW_LIMIT ? `, ${g.from} to ${g.from + g.rows.length - 1}` : ""}
              </span>
              <span className="btn secondary [details[open]>summary_&]:!hidden">Show them</span>
            </span>
          }
        >
          <DataTable
            label={`The paper's questions · ${g.skill} · ${g.level}${g.from > 1 ? ` · from ${g.from}` : ""}`}
            rows={g.rows}
            rowKey={(x) => x.id}
            more={{ page: 1, href: () => here }}
            extras={{ attrs: (x) => ({ "data-item": x.item_key, id: `q-${x.id}`, className: "has-[:checked]:!bg-[var(--highlight)] has-[:checked]:[&>td]:!bg-[var(--highlight)]" }) }}
            columns={[
              ...(editable
                ? [
                    {
                      key: "remove",
                      label: "Remove",
                      keep: true,
                      width: "6rem",
                      value: () => "Remove",
                      cell: (x: Row) => (
                        <label className="inline-flex min-h-[var(--tap)] min-w-[var(--tap)] cursor-pointer items-center justify-center">
                          <input type="checkbox" name="item_ids" value={x.id} aria-label={`Remove question ${x.n}`} className="size-[var(--space-3)] accent-[var(--action)]" />
                        </label>
                      ),
                    },
                  ]
                : []),
              { key: "n", label: "#", num: true, width: "3rem", value: (x: Row) => x.n },
              { key: "q", label: "Question", value: (x: Row) => x.text, cell: (x: Row) => <Printed q={x} /> },
              { key: "level", label: "Level", width: "6rem", value: (x: Row) => x.level },
              { key: "kind", label: "Kind", width: "10rem", value: (x: Row) => x.kind_words },
            ]}
          />
        </Fold>
      ))}
    </div>
  );
}
