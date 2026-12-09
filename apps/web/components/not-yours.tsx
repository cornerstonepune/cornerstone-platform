import Link from "next/link";
import { Body, PageHeader } from "./parts";

/** What an educator reads for a paper, scan or answer they do not see (goals/own_who_sees_answers.yaml). */
export const PAPER_NOT_YOURS = "This paper belongs to another class. Nothing of it is shown, and nothing was changed.";

/** What a page for another class shows an educator (goals/f1b-my-classes-first.yaml): that it is not theirs, and
 *  nothing of it — no child's name, no paper, no answer. */
export function NotYours({ what, paper, right }: { what: string; paper?: boolean; /** The page is not in the person's rights (ADR 0174), not a class that is not theirs. */ right?: boolean }) {
  if (right)
    return (
      <>
        <PageHeader stage="Your role" title="Not yours to open" sub="Roles and access gives each role the pages it opens." />
        <Body>
          <p className="max-w-[60ch]">{what} is not yours to open: no role you hold includes it. Nothing of it is shown, and nothing was changed.</p>
          <p className="mt-3">
            <Link href="/guide" className="underline underline-offset-2">
              Help
            </Link>
          </p>
        </Body>
      </>
    );
  return (
    <>
      <PageHeader stage="Your classes" title="Not one of your classes" sub="The coordinator links you to the classes you teach." />
      <Body>
        <p className="max-w-[60ch]">{paper ? PAPER_NOT_YOURS : `${what} is not one of your classes.`}</p>
        <p className="mt-3">
          <Link href="/my-day" className="underline underline-offset-2">
            Back to Today
          </Link>
        </p>
      </Body>
    </>
  );
}
