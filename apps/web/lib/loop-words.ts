import type { IconName } from "@/lib/icons";

// The words of the two feedback loops (ADR 0274), shared by the pages that write them and the pages that read them.
export type Went = "well" | "mixed" | "not";
export const WENT: Record<Went, { words: string; icon: IconName; on: string; state: "fine" | "doSoon" | "doNow"; tone: "ok" | "wait" | "late" }> = {
  well: { words: "Went well", icon: "worked", on: "border-[var(--state-ok)] bg-[var(--state-ok-bg)]", state: "fine", tone: "ok" },
  mixed: { words: "Mixed", icon: "as-expected", on: "border-[var(--state-wait)] bg-[var(--state-wait-bg)]", state: "doSoon", tone: "wait" },
  not: { words: "Didn't work", icon: "not-worked", on: "border-[var(--state-late)] bg-[var(--state-late-bg)]", state: "doNow", tone: "late" },
};

export type LearningKind = "worked" | "broke" | "change";
export const LEARNING: Record<LearningKind, { title: string; ask: string; hint: string; icon: IconName; tone: "ok" | "late" | "wait" }> = {
  worked: { title: "What worked", ask: "What worked well?", hint: "For example: the house relay kept every child moving.", icon: "worked", tone: "ok" },
  broke: { title: "What broke", ask: "What went wrong?", hint: "For example: the sound system failed at 9:40 and the march had no music.", icon: "urgent", tone: "late" },
  change: { title: "Change next time", ask: "What should we do differently next time?", hint: "For example: test the sound system the day before.", icon: "idea", tone: "wait" },
};
