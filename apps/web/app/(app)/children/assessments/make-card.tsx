import { Card } from "@/components/cards";
import Link from "@/components/link";
import { ActionButton, ActionSummary } from "@/components/ui/action";
import { OWN_TITLE_MAX } from "@/lib/maker";

// What a paper is, as it prints at its top (Nimish, 17 Dec 2026: "within make an assessment there are types of assessment ... whatever type
// of the assessment is what comes on the printable paper"; ADR 0247, 0249). A home assessment is each child's own next step, sent home.
const TYPES = [
  ["assessment", "Class assessment", "Sat in class, to see what is secure."],
  ["focus", "Home assessment", "Each child\u2019s own next step, sent home."],
  ["evaluation", "Evaluation", "Sat in class, the term\u2019s evaluation."],
  ["practice", "Class practice", "Sat in class, to practise."],
] as const;

/** The page's one primary action (ADR 0213: a typed `make` action): Make an assessment opens the types; the one chosen opens the maker on
 *  this screen with it chosen, and the class, skills and children are picked there. A ready-made worksheet is the one other way in. */
/** `start`: opened already, for the menu's New, Assessment (ADR 0293). */
export function MakeCard({ start }: { start?: boolean }) {
  return (
    <details data-make className="relative" open={start}>
      <ActionSummary kind="make" primary data-make-open="">
        Make an assessment
      </ActionSummary>
      <Card as="section" aria-label="Make an assessment" className="b-card absolute right-0 z-10 mt-2 w-96" data-kind="assessment" data-make-ways="">
        <form method="get" action="/children/assessments" className="grid gap-[var(--space-1)]">
          <input type="hidden" name="make" value="class" />
          <p className="m-0 text-[length:var(--text-secondary)] text-[var(--ink-muted)]">What prints at the top of the paper</p>
          {TYPES.map(([v, words, line], i) => (
            <label key={v} className="flex items-start gap-[var(--space-2)] rounded-[var(--radius-control)] p-[var(--space-1)] has-[:checked]:bg-[var(--action-soft)]" data-make-type={v}>
              <input type="radio" name="kind" value={v} defaultChecked={i === 0} className="mt-[var(--space-0)]" />
              <span>
                <span className="block font-semibold">{words}</span>
                <span className="block text-[length:var(--text-secondary)] text-[var(--ink-muted)]">{line}</span>
              </span>
            </label>
          ))}
          <label className="grid gap-[var(--space-0)] p-[var(--space-1)]" data-make-own="">
            <span className="font-semibold">Your own name <span className="font-normal text-[var(--ink-muted)]">(optional)</span></span>
            <input name="title" maxLength={OWN_TITLE_MAX} className="input" placeholder="e.g. Unit 3 check-in" aria-describedby="own-name-note" />
            <span id="own-name-note" className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">Printed at the top in place of the type.</span>
          </label>
          <ActionButton kind="make" small type="submit" className="mt-[var(--space-1)] justify-self-start">Choose the class</ActionButton>
          <Link href="/children/assessments?make=sheet" className="text-[length:var(--text-secondary)]">Or start from a ready-made worksheet</Link>
        </form>
      </Card>
    </details>
  );
}
