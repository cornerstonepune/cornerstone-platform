/** @jsxImportSource react */
// A grade wears its stage (tokens.json meanings.stage.grades; DESIGN.md §0 rules 3a and 11): tint and ink from the stage, words from the grade row's
// name, passed in by the caller and shown as is (no grade name lives in code). A code the map does not know is a neutral chip showing the label,
// claiming no stage. No stage icon exists in lib/icons.tsx, so the chip carries none.
import tokens from "../design-system/tokens.json";

const GRADES: Record<string, string> = tokens.meanings.stage.grades;

/** The stage a grade code belongs to, or undefined when the map does not know it. */
export const stageOf = (grade: string | undefined): string | undefined => (grade !== undefined && Object.hasOwn(GRADES, grade) ? GRADES[grade] : undefined);

export function GradeChip({ grade, label }: { grade: string; label: string }) {
  return (
    <span data-block="GradeChip" data-stage={stageOf(grade)} className="b-gchip">
      {label}
    </span>
  );
}
