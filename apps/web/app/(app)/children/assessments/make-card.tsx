import { Card } from "@/components/cards";
import { ActionSummary } from "@/components/ui/action";
import { Icon, ICON_SIZE } from "@/lib/icons";

const WAYS = [
  ["class", "For a class", "class"],
  ["each", "For each child", "class"],
  ["one", "For one child", "child"],
  ["sheet", "A ready-made worksheet", "form"],
] as const;

/** The page's one primary action (ADR 0213: a typed `make` action): Make an assessment, a button under the title that opens the four ways in. Each opens
 *  the maker for that way, on this screen; the assessment it makes appears in its grade and topic, waiting for approval or print. */
export function MakeCard() {
  return (
    <details data-make className="relative">
      <ActionSummary kind="make" primary data-make-open="">
        Make an assessment
      </ActionSummary>
      <Card as="section" aria-label="Make an assessment" className="b-card absolute z-10 mt-2" data-kind="assessment" data-make-ways="">
        <form method="get" action="/children/assessments" className="flex flex-wrap items-center gap-2">
          {WAYS.map(([v, words, icon]) => (
            <button key={v} type="submit" name="make" value={v} className="b-btn">
              <Icon name={icon} size={ICON_SIZE.row} />
              {words}
            </button>
          ))}
        </form>
      </Card>
    </details>
  );
}
