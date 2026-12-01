import { Question } from "@/components/question";
import type { ItemRow } from "@/lib/queries-bank";

// A question on a copy before it prints: its own words as it prints (goals/paper_review_add_remove.yaml), and the paper as the engine reviews it.

export type Q = {
  id: string;
  item_key: string;
  fmt: string;
  stem: string;
  spec: ItemRow["spec"];
  text: string;
  skill_set: string;
  skill: string | null;
  topic_name: string | null;
  level: string;
  kind: string | null;
  kind_words: string | null;
  days?: number | null;
};
export type Covers = { skill_set: string; name: string; level: string; n: number };
export type Review = {
  qr: string;
  child_id: string | null;
  kind: string;
  state: "waiting" | "approved" | "printed" | "replaced";
  why_not: string;
  newer: string | null;
  approved_by: string | null;
  questions: Q[];
  covers: Covers[];
  min: number;
  max: number;
  pages: number;
  /** Who made the edit this copy is, where it is one. */
  changed_by: string | null;
};

/** A question drawn as the page prints it, from its own row: the one drawing the bank and the answer key use. */
export function Printed({ q }: { q: Q }) {
  const it: ItemRow = { ...q, responses: [], status: "active", times_used: 0, skill_set_code: q.skill_set, skill_set_name: q.skill, difficulty: q.level };
  return <Question it={it} />;
}
