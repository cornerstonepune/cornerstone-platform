import type { ReactNode } from "react";
import { CueTile, type CueName } from "@/components/cue";
import Link from "@/components/link";

/** Where a parent can go from here (ADR 0279): the thing's tile and its words in one pill, a finger wide. The one main action of a page stays
 *  an `ActionLink`; everything beside it is one of these, never a row of underlined words. */
export function ParentGo({ cue, href, children }: { cue: CueName; href: string; children: ReactNode }) {
  return (
    <Link href={href} data-block="ParentGo" className="b-go">
      <CueTile cue={cue} quiet />
      {children}
    </Link>
  );
}

/** The pills together, wrapping. */
export const ParentGos = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap gap-[var(--space-2)]">{children}</div>;
