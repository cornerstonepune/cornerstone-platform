import { Notice } from "@/components/parts";
import { ActionLink } from "@/components/ui/action";
import { deadline } from "@/lib/deadline";
import { observationAreas, observationsOf } from "@/lib/observations";
import { pendingResults } from "@/lib/queries";
import type { Who } from "@/lib/reach";
import { schoolToday } from "@/lib/school-clock";
import { AddObservation } from "./observe";
import { viewHref } from "./tabs";

// What every view of a child's page carries (ADR 0268): the "to check" banner and the Add a note button. The page's own views build
// them from what they already read; the Objective map, Report card and Parent report read them here.

/** To check is a banner on every view (it was a tab): what waits, one button to it. */
export function ToCheck({ id, name, waiting }: { id: string; name: string; waiting: number }) {
  if (!waiting) return null;
  return (
    <div data-to-check className="print:hidden">
      <Notice tone="terracotta">
        <span className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
          <span>
            <b>
              {waiting} {waiting === 1 ? "answer" : "answers"} to check
            </b>{" "}
            on {name}&apos;s papers. Results may change.
          </span>
          <ActionLink kind="check" href={viewHref(id, "tocheck")}>
            Check
          </ActionLink>
        </span>
      </Notice>
    </div>
  );
}

/** The banner and the note button for a view outside the page. A reader without note reach (observations_of refuses) gets no button. */
export async function childBar(id: string, name: string, me: Who, primary = false) {
  const [pending, notes, areas, today] = await deadline(
    Promise.all([pendingResults(id, me), observationsOf(id).then(() => true, () => false), observationAreas(), schoolToday()]),
  );
  return {
    waiting: pending.length,
    banner: <ToCheck id={id} name={name} waiting={pending.length} />,
    note: notes ? <AddObservation child={id} name={name} areas={areas} today={today} label="Add a note" header primary={primary} /> : null,
  };
}
