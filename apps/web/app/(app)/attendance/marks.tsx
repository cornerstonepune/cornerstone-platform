"use client";

// The morning register of one class (SO-register, ADR 0166; ADR 0213): one grid row a child with Here / Away / Late, the parent's words
// when they told us, "Everyone here" to start from all present, and ticks to mark many children at once. Each child starts as the page
// says (their mark, else Away when a parent told us, else Here). The radios belong to the save form by its id, so the tick bar's own
// form is never inside it.
import { useState } from "react";
import { DataTable } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { ActionButton } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import type { Column } from "@/lib/ux-rules";
import type { Mark } from "./data";

const CHOICES: [Mark, string][] = [["here", "Here"], ["away", "Away"], ["late", "Late"]];
export type Row = { id: string; name: string; start: Mark; words: string | null };

export function Marks({ rows, action, classId, on }: { rows: Row[]; action: (form: FormData) => Promise<void>; classId: string; on: string }) {
  const [marks, setMarks] = useState<Record<string, Mark>>(() => Object.fromEntries(rows.map((r) => [r.id, r.start])));
  const n = (m: Mark) => Object.values(marks).filter((x) => x === m).length;
  const late = n("late");
  const save = `register-${classId}`;
  const pick = `register-pick-${classId}`;
  const mark = (m: Mark) => (data: FormData) => {
    const ids = data.getAll("child").map(String);
    setMarks((was) => ({ ...was, ...Object.fromEntries(ids.map((id) => [id, m])) }));
    document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][form="${pick}"]`).forEach((x) => {
      x.checked = false;
      x.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  const columns: Column<Row>[] = [
    { key: "child", label: "Child", keep: true, width: "14rem", value: (r) => r.name, cell: (r) => <b id={`name-${r.id}`}><EntityLink kind="child" id={r.id}>{r.name}</EntityLink></b> },
    {
      key: "mark",
      label: "Today",
      keep: true,
      line: true,
      bare: true,
      width: "15rem",
      value: (r) => marks[r.id],
      cell: (r) => (
        <span className="b-seg" role="group" aria-labelledby={`name-${r.id}`}>
          {CHOICES.map(([m, label]) => (
            <label key={m} className="inline-flex">
              <input type="radio" form={save} className="peer sr-only" name={`mark-${r.id}`} value={m} checked={marks[r.id] === m} onChange={() => setMarks({ ...marks, [r.id]: m })} />
              <span className="inline-flex min-h-[var(--tap)] min-w-[var(--tap)] cursor-pointer items-center justify-center rounded-[var(--radius-control)] px-[var(--space-2)] text-[length:var(--text-secondary)] text-[color:var(--ink-muted)] peer-checked:bg-[var(--panel)] peer-checked:font-semibold peer-checked:text-[color:var(--ink)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--focus)] md:min-h-7">
                {label}
              </span>
            </label>
          ))}
        </span>
      ),
    },
    { key: "told", label: "Parent told us", line: true, width: "16rem", value: (r) => r.words, cell: (r) => (r.words ? <span>{r.words}</span> : null) },
  ];
  return (
    <div className="grid gap-[var(--space-2)]" data-register={classId}>
      <div className="flex flex-wrap items-center gap-[var(--space-2)]">
        <Button type="button" variant="outline" onClick={() => setMarks(Object.fromEntries(rows.map((r) => [r.id, "here" as Mark])))}>
          Everyone here
        </Button>
        <span className="b-muted text-[length:var(--text-secondary)]">or tick children to mark them together</span>
      </div>
      <DataTable<Row>
        label="Register"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        more={{ page: 1, href: () => "" }}
        limit={rows.length}
        tone={() => undefined}
        wide
        select={{
          form: pick,
          name: "child",
          value: (r) => r.id,
          label: (r) => r.name,
          noun: ["child", "children"],
          actions: CHOICES.map(([m, label]) => (
            <Button key={m} type="submit" variant="outline" formAction={mark(m)}>
              Mark {label.toLowerCase()}
            </Button>
          )),
        }}
      />
      <form id={save} action={action} className="b-selbar flex flex-wrap items-center justify-between" role="group" aria-label="Save the register">
        <input type="hidden" name="class" value={classId} />
        <input type="hidden" name="on" value={on} />
        <span>{`${n("here")} here · ${n("away")} away${late ? ` · ${late} late` : ""}`}</span>
        <ActionButton kind="take" primary>
          Save register
        </ActionButton>
      </form>
    </div>
  );
}
