import Link from "@/components/link";
import { Notice } from "@/components/parts";
import { ActionLink } from "@/components/ui/action";
import { deadline } from "@/lib/deadline";
import { homeOf } from "@/lib/entities";
import { observationAreas, observationsOf } from "@/lib/observations";
import { familyOfChild, pendingResults, type ChildRow } from "@/lib/queries";
import type { Who } from "@/lib/reach";
import { myRights } from "@/lib/rights";
import { schoolToday } from "@/lib/school-clock";
import { AddObservation } from "./observe";
import { viewHref } from "./tabs";

// What every view of a child's page carries (ADR 0268, 0291): the "to check" banner, the Add a note button and the links to the rest of
// this child. The page's own views build the first two from what they already read; the Objective map, Report card and Parent report read
// them here.

/** The child's whole name, the title of every view of their page: two children of one class can share a first name. */
export const childName = (c: Pick<ChildRow, "first_name" | "last_name">) => [c.first_name, c.last_name].filter(Boolean).join(" ");

/** The rest of this child, one press away on every view: their days (where the page has read them), their care, their parents, their class.
 *  Attendance and Grade and class were tabs (console by role, B3). A link the person's rights do not open is not drawn. */
export async function ChildLinks({ child, present = null }: { child: Pick<ChildRow, "id" | "first_name" | "class_id" | "roll_no">; present?: number | null }) {
  const [family, rights] = await deadline(Promise.all([familyOfChild(child.id), myRights()]));
  const parents = homeOf("family", family, rights);
  const look = "inline-flex min-h-[var(--tap)] items-center whitespace-nowrap text-[length:var(--text-label)]";
  return (
    <nav aria-label={`More about ${child.first_name}`} className="inline-flex flex-wrap items-center gap-x-[var(--space-3)]" data-child-links>
      {present === null ? null : (
        <Link href={viewHref(child.id, "attendance")} className="b-gchip whitespace-nowrap max-md:min-h-[var(--tap)]" data-attendance-chip title="Days present in the last 40 school days">
          Present {present}%
        </Link>
      )}
      <Link href={viewHref(child.id, "care")} className={look}>Care and emergency</Link>
      {parents ? <Link href={parents} className={look}>Parents and fees</Link> : null}
      {child.class_id ? <Link href={`/children/${child.class_id}?open=child:${encodeURIComponent(child.roll_no)}`} className={look}>The class</Link> : null}
      <Link href={viewHref(child.id, "class")} className={look} data-edit-class>Edit grade and class</Link>
    </nav>
  );
}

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

/** The banner, the note button and the links for a view outside the page. A reader without note reach (observations_of refuses) gets no button. */
export async function childBar(child: ChildRow, me: Who, primary = false) {
  const { id, first_name: name } = child;
  const [pending, notes, areas, today] = await deadline(
    Promise.all([pendingResults(id, me), observationsOf(id).then(() => true, () => false), observationAreas(), schoolToday()]),
  );
  return {
    waiting: pending.length,
    banner: <ToCheck id={id} name={name} waiting={pending.length} />,
    note: notes ? <AddObservation child={id} name={name} areas={areas} today={today} label="Add a note" header primary={primary} /> : null,
    links: <ChildLinks child={child} />,
  };
}
