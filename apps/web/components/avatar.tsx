/** @jsxImportSource react */
// A person's initials in a round chip (DESIGN.md §0 rule 3a). The name is always beside it, so it is hidden from a screen reader. A child's wears
// its grade's stage tint; an adult's (no grade) is neutral.
import { initialsOf } from "@/lib/initials";
import { stageOf } from "./grade-chip";

export function Avatar({ name, grade }: { name: string; grade?: string }) {
  const initials = initialsOf(name);
  if (!initials) return null;
  return (
    <i data-block="Avatar" data-stage={stageOf(grade)} aria-hidden="true" className="b-avatar">
      {initials}
    </i>
  );
}
