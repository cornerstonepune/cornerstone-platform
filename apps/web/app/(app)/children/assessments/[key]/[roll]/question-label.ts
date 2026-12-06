import type { CaptureAnswer } from "@/lib/queries-read";

/** The name a question goes by on the paper, as the old Marking page called it: its slot ("4a" where a question has parts, else its number), with a letter for each box of a question with several ("4a" to "4d"),
 *  else its place on the page. */
export const qLabel = (a: Pick<CaptureAnswer, "n" | "slot" | "step">, index = -1) => `${a.slot || a.n || (index >= 0 ? index + 1 : "")}${a.step ?? ""}`;
