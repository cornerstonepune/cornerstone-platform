import type { PaperListRow } from "@/lib/queries-papers";
import { mayEdit } from "./copy-columns";

const s = (n: number, one: string, more: string) => (n === 1 ? one : more);

/** What to notice over the copies waiting for approval: how many wait, how many can be edited while they wait and which cannot, or how many
 *  wait after an edit. Nothing when none waits, or for a paper an educator does not edit here. */
export function madeLine(kind: string, live: readonly PaperListRow[], edited: ReadonlySet<string>, names: ReadonlyMap<string, string>): string {
  const made = live.filter((p) => p.stage === "made");
  if (!made.length || !["focus", "practice", "assessment"].includes(kind)) return "";
  const after = made.filter((p) => edited.has(p.id));
  const out = live.length - made.length;
  if (after.length === made.length && out)
    return `${after.length} of ${live.length} copies ${s(after.length, "waits", "wait")} for approval after an edit; ${out} ${s(out, "is", "are")} approved.`;
  const fixed = made.filter((p) => !mayEdit(kind, p));
  const can = made.length - fixed.length;
  const name = (p: PaperListRow) => (p.child_id && names.get(p.child_id)) || (p.roll_no ? `roll ${p.roll_no}` : p.qr);
  const wait = `${made.length} ${s(made.length, "copy waits", "copies wait")} for your approval`;
  if (!fixed.length) return `${wait} and can be edited while ${s(made.length, "it waits", "they wait")}.`;
  const why = fixed.length <= 2 ? `${fixed.map((p) => `${name(p)}'s`).join(" and ")} ${s(fixed.length, "is a library worksheet", "are library worksheets")} and cannot` : `${fixed.length} are library worksheets and cannot`;
  return can ? `${wait}: ${can} can be edited while ${s(can, "it waits", "they wait")}; ${why}.` : `${wait}. ${why}.`.replace(/\. (\w)/, (_, c: string) => `. ${c.toUpperCase()}`);
}
