import { dateWords } from "@/lib/week";
import type { Request } from "./data";

// The words a leave request is said in, on Leave and on the member of staff's own page.
export const KIND: Record<string, string> = { sick: "Sick", personal: "Personal", family: "Family", training: "Training", other: "Other" };
export const PART: Record<string, string> = { whole: "Whole day", first_half: "First half", second_half: "Second half" };
export const dates = (r: Pick<Request, "from_on" | "to_on">) => (r.from_on === r.to_on ? dateWords(r.from_on) : `${dateWords(r.from_on)} to ${dateWords(r.to_on)}`);
