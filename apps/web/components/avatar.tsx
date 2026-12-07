/** @jsxImportSource react */
// A person's initials in a round chip (DESIGN.md §0 rule 3a). The name is always beside it, so it is hidden from a screen reader. A child's wears
// its grade's stage tint; an adult's (no grade) is neutral.
import { stageOf } from "./grade-chip";

export function Avatar({ name, grade }: { name: string; grade?: string }) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = [words[0], words.length > 1 ? words[words.length - 1] : ""].map((w) => w?.[0] ?? "").join("").toUpperCase();
  if (!initials) return null;
  return (
    <i data-block="Avatar" data-stage={stageOf(grade)} aria-hidden="true" className="b-avatar">
      {initials}
    </i>
  );
}
