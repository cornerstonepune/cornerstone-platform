/** @jsxImportSource react */
// A grade wears its stage (tokens.json meanings.stage.grades; DESIGN.md §0 rules 3a and 11): tint and ink from the stage, words from the grade row's
// name, passed in by the caller and shown as is (no grade name lives in code). A code the map does not know is a neutral chip showing the label,
// claiming no stage. No stage icon exists in lib/icons.tsx, so the chip carries none.
import Link from "next/link";
import { classSaid } from "@/lib/grade-said";
import tokens from "../design-system/tokens.json";

const GRADES: Record<string, string> = tokens.meanings.stage.grades;

/** The stage a grade code belongs to, or undefined when the map does not know it. */
export const stageOf = (grade: string | undefined): string | undefined => (grade !== undefined && Object.hasOwn(GRADES, grade) ? GRADES[grade] : undefined);

/** `href` makes the chip the link itself (a grade cell that filters or opens its grade): one chip, never a chip beside a plain link (ADR 0213 amendment). */
export function GradeChip({ grade, label, href }: { grade: string; label: string | null | undefined; href?: string }) {
  if (href)
    return (
      <Link href={href} data-block="GradeChip" data-stage={stageOf(grade)} className="b-gchip">
        {classSaid(label) || "No class yet"}
      </Link>
    );
  return (
    <span data-block="GradeChip" data-stage={stageOf(grade)} className="b-gchip">
      {classSaid(label) || "No class yet"}
    </span>
  );
}
