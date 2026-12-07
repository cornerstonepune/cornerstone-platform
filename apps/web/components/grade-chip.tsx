/** @jsxImportSource react */
// A grade wears its stage (tokens.json meanings.stage.grades; DESIGN.md §0 rules 3a and 11): tint, ink and the school's label. A code the map does
// not know is a neutral chip with the code as it came, claiming no stage. No stage icon exists in lib/icons.tsx, so the chip carries none.
import tokens from "../design-system/tokens.json";

const GRADES: Record<string, string> = tokens.meanings.stage.grades;

/** The stage a grade code belongs to, or undefined when the map does not know it. */
export const stageOf = (grade: string | undefined): string | undefined => (grade ? GRADES[grade] : undefined);

const LABELS: Record<string, string> = { PG: "Playgroup", N: "Nursery" };
const labelOf = (grade: string) => LABELS[grade] ?? (/^G\d+$/.test(grade) && stageOf(grade) ? `Grade ${grade.slice(1)}` : grade);

export function GradeChip({ grade }: { grade: string }) {
  return (
    <span data-block="GradeChip" data-stage={stageOf(grade)} className="b-gchip">
      {labelOf(grade)}
    </span>
  );
}
