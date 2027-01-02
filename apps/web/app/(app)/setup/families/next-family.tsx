"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import Link from "@/components/link";

// Working through a list (ADR 0336): the families of the filter last open on Families or Money, in its order, so the office does one family and goes straight to
// the next. Kept in this browser tab only, ids and the filter's own words, never a name; a page opened some other way shows nothing.
const RUN = "cs.families";
type Run = { said: string; ids: string[]; /** the fee year that list shows, when it is Money's */ year?: string };
const never = () => () => {};
const kept = () => { try { return sessionStorage.getItem(RUN); } catch { return null; } };

/** On the list: remember what it shows. No filter on, or a list of one, is nothing to work through. */
export function KeepRun({ said, ids, year }: Run) {
  const run = said && ids.length > 1 ? JSON.stringify({ said, ids, year }) : "";
  useEffect(() => {
    try {
      if (run) sessionStorage.setItem(RUN, run);
      else sessionStorage.removeItem(RUN);
    } catch {
      // storage refused (a private window): the family's page shows no next family
    }
  }, [run]);
  return null;
}

/** On a family's page: where it stands in that list, and the family before and after it. */
export function NextFamily({ id }: { id: string }) {
  const raw = useSyncExternalStore(never, kept, () => null);
  if (!raw) return null;
  const { said, ids, year } = JSON.parse(raw) as Run;
  const at = ids.indexOf(id);
  if (at < 0) return null;
  const to = (n: number, words: string) => (ids[n]
    ? <Button asChild variant="outline" size="sm"><Link href={`/setup/families/${ids[n]}${year ? `?year=${encodeURIComponent(year)}` : ""}`}>{words}</Link></Button>
    : <Button variant="outline" size="sm" disabled>{words}</Button>);
  return (
    <nav aria-label="Families of this list" className="ml-auto flex flex-wrap items-center gap-[var(--space-2)]">
      <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">{said}, <span className="num">{at + 1} of {ids.length}</span></span>
      {to(at - 1, "Previous")}
      {to(at + 1, "Next family")}
    </nav>
  );
}
