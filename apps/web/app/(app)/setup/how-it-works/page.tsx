import { Screen } from "@/components/app-frame";
import { EngineMap } from "@/components/engine-map";
import { requireStaff } from "@/lib/auth";
import { screenHref } from "@/lib/built";
import { liveMeasures } from "@/lib/workflows";

// The engine's map as a page (components/engine-map.tsx; the footer opens the same map as a dialog, ADR 0187). The page answers at once:
// the live numbers follow, and never hold the map back.
export default async function HowItWorks({ searchParams }: { searchParams: Promise<{ builders?: string }> }) {
  await requireStaff();
  const { builders } = await searchParams;
  return (
    <Screen
      stage="The engine"
      title="How it works"
      purpose="The twelve steps agreed with the school: what each does, hands on and has made so far."
      next={{ href: screenHref("setup") ?? "/", label: "Setup" }}
    >
      <EngineMap counts={liveMeasures()} builders={builders === "1"} />
    </Screen>
  );
}
