import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { EngineMap } from "@/components/engine-map";
import { requireStaff } from "@/lib/auth";
import { screenHref } from "@/lib/built";
import { liveMeasures } from "@/lib/workflows";

// The engine's map as a page (components/engine-map.tsx; the footer opens the same map as a dialog, ADR 0187). The page answers at once:
// the live numbers follow, and never hold the map back.
export default async function HowItWorks() {
  await requireStaff();
  return (
    <Screen
      stage="The engine"
      title="How it works"
      purpose="The twelve steps agreed with the school: what each does, what it hands on, what it has made so far, and which work for one subject only."
      action={
        <Link href={screenHref("setup") ?? "/"} className="btn">
          Setup
        </Link>
      }
      next={{ href: screenHref("setup") ?? "/", label: "Setup" }}
    >
      <EngineMap counts={liveMeasures()} />
    </Screen>
  );
}
