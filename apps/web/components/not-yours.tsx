import type { ReactNode } from "react";
import { Screen } from "./app-frame";
import { Button } from "./ui/button";
import Link from "./link";

/** What an educator reads for a paper, scan or answer they do not see (goals/own_who_sees_answers.yaml). */
export const PAPER_NOT_YOURS = "This paper belongs to another class. Nothing of it is shown, and nothing was changed.";

/** Every page that says no: the same top as any other page, one line that says why, and the way on. Nothing of what was asked for is shown. */
export function Refused({ title, purpose, back, children }: { title: string; purpose: string; back: { href: string; label: string }; children: ReactNode }) {
  return (
    <Screen stage="" title={title} purpose={purpose}>
      <p className="m-0 max-w-[62ch]" role="status">{children}</p>
      <Button asChild variant="outline" className="w-fit">
        <Link href={back.href}>{back.label}</Link>
      </Button>
    </Screen>
  );
}

/** What a page for another class shows an educator (goals/f1b-my-classes-first.yaml): that it is not theirs, and
 *  nothing of it — no child's name, no paper, no answer. */
export function NotYours({ what, paper, right }: { what: string; paper?: boolean; /** The page is not in the person's rights (ADR 0174), not a class that is not theirs. */ right?: boolean }) {
  if (right)
    return (
      <Refused title="Not yours to open" purpose="Roles and access gives each role the pages it opens." back={{ href: "/guide", label: "Help" }}>
        {what} is not yours to open: no role you hold includes it. Nothing of it is shown, and nothing was changed.
      </Refused>
    );
  return (
    <Refused title="Not one of your classes" purpose="The coordinator links you to the classes you teach." back={{ href: "/my-day", label: "Back to My day" }}>
      {paper ? PAPER_NOT_YOURS : `${what} is not one of your classes.`}
    </Refused>
  );
}
