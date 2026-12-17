import { Screen } from "@/components/app-frame";
import { EngineMap } from "@/components/engine-map";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { requireStaff } from "@/lib/auth";
import { screenHref } from "@/lib/built";
import { liveMeasures } from "@/lib/workflows";
import { STEPS, WORKFLOWS } from "@/lib/workflows-map";

// The engine's map as a page (components/engine-map.tsx; the footer opens the same map as a dialog, ADR 0187). The page answers at once:
// the live numbers follow, and never hold the map back. The workflows are the table's filter tags, with their counts (ADR 0213).
export default async function HowItWorks({ searchParams }: { searchParams: Promise<{ builders?: string; w?: string }> }) {
  await requireStaff();
  const { builders, w } = await searchParams;
  const workflow = WORKFLOWS.some((x) => x.code === w) ? w : undefined;
  return (
    <Screen
      stage="School setup"
      title="How it works"
      purpose="The twelve steps agreed with the school: what each does, hands on and has made so far."
      action={
        builders === "1" ? null : (
          <Link href={`/setup/how-it-works?builders=1${workflow ? `&w=${workflow}` : ""}`} className="btn secondary" data-builders>
            For builders: files and commands
          </Link>
        )
      }
      next={{ href: screenHref("setup") ?? "/", label: "Setup" }}
    >
      <FilterBar
        action="/setup/how-it-works"
        filters={[]}
        keep={{ builders }}
        segments={{
          name: "w",
          label: "Workflow",
          all: { value: "", label: "Every step", count: STEPS.length },
          options: WORKFLOWS.map((x) => ({ value: x.code, label: `${x.code} ${x.name}`, count: STEPS.filter((s) => s.workflow === x.code).length })),
          value: workflow,
        }}
      />
      <EngineMap counts={liveMeasures()} builders={builders === "1"} workflow={workflow} buildersLink={false} />
    </Screen>
  );
}
