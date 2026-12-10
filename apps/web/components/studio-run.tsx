import { CodeTag } from "@/components/chain-strip";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/data-table";
import { Refresh } from "@/components/refresh";
import { StatusChip, type State } from "@/components/status-chip";
import { rupees, type Estimate, type Row, type StepRun } from "@/lib/studio";
import type { Column } from "@/lib/ux-rules";

// Running one Curriculum Studio step (#1393, ADR 0211, drawing s3): what it would do and cost, priced by the engine's code, with Start; its
// latest run (running with Pause, paused, done, or an error with why); and step 6's refused lessons, each with "Rewrite · ₹n" for that row
// alone. The page's server actions do the asking; the engine checks the right and the cap again.
const STATE: Record<StepRun["state"], State> = { running: "waiting", paused: "stopped", done: "done", error: "fixThis", stalled: "fixThis" };
// A run a person can carry on: paused by them, or stalled (no sign of life); the next start does only what is not yet done.
const RESUMES: readonly StepRun["state"][] = ["paused", "stalled"];
type Act = (form: FormData) => Promise<void>;

function Send({ action, label, fields, variant = "default" }: { action: Act; label: string; fields: Record<string, string>; variant?: "default" | "outline" }) {
  return (
    <form action={action}>
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <Button type="submit" variant={variant} size="sm">
        {label}
      </Button>
    </form>
  );
}

export function StepRunner({ step, build, back, cost, run, start, pause }: { step: string; build: string; back: string; cost: Estimate; run: StepRun | null | undefined; start: Act; pause: Act }) {
  const running = run?.state === "running";
  return (
    <div data-run={step} className="flex flex-wrap items-center gap-[var(--space-2)]">
      <span data-estimate>
        {cost.items.toLocaleString("en-IN")} to do · ≈ {rupees(cost.rupees)}
      </span>
      {run ? (
        <span className="flex items-center gap-[var(--space-1)]">
          <span data-run-state>
            <StatusChip state={STATE[run.state]} words={run.state} />
          </span>
          <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">
            {run.done.toLocaleString("en-IN")} done{run.why ? ` · ${run.why}` : ""}
          </span>
        </span>
      ) : null}
      {running ? <Refresh everyMs={3000} /> : null}
      {running ? (
        <Send action={pause} label="Pause" variant="outline" fields={{ run: run.id, back }} />
      ) : (
        <Send action={start} label={`${run && RESUMES.includes(run.state) ? "Resume" : run?.state === "error" ? "Start again" : "Start"} · ≈ ${rupees(cost.rupees)}`} fields={{ build, step, back }} />
      )}
    </div>
  );
}

/** Step 6's refused lessons: the objective, the checker's reason, and a rewrite of that row alone at its own price. */
export function RefusedRows({ rows, prices, build, back, start, running }: { rows: Row[]; prices: Map<string, number>; build: string; back: string; start: Act; running: boolean }) {
  const text = (v: Row[string]) => (v == null ? "" : String(v));
  const columns: Column<Row>[] = [
    { key: "lo", label: "Objective", width: "9rem", value: (r) => text(r.lo), cell: (r) => <CodeTag kind="objective">{text(r.lo)}</CodeTag> },
    { key: "wording", label: "Wording", value: (r) => text(r.wording) },
    { key: "why", label: "Why the checker refused it", value: (r) => text(r.why) },
  ];
  return (
    <DataTable
      label="Refused by the checker"
      columns={columns}
      rows={rows}
      rowKey={(r) => text(r.lo)}
      limit={rows.length}
      more={{ page: 1, href: () => back }}
      extras={{ attrs: (r) => ({ "data-refused": text(r.lo) }) }}
      actionsWidth="9rem"
      actions={(r) => (running ? null : <Send action={start} label={`Rewrite · ${rupees(prices.get(text(r.lo)) ?? 0)}`} variant="outline" fields={{ build, step: "lessons", only: text(r.lo), back }} />)}
    />
  );
}
