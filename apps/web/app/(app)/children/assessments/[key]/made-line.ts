import type { PaperListRow } from "@/lib/queries-papers";
import { mayEdit } from "./copy-columns";

const s = (n: number, one: string, more: string) => (n === 1 ? one : more);

/** What to notice over the copies waiting for approval: how many wait, how many can be edited while they wait and which cannot, or how many
 *  wait after an edit. Nothing when none waits, or for a paper an educator does not edit here. */
export function madeLine(kind: string, live: readonly PaperListRow[], edited: ReadonlySet<string>, names: ReadonlyMap<string, string>): string {
  const made = live.filter((p) => p.stage === "made");
  if (!made.length || !["focus", "practice", "assessment", "evaluation"].includes(kind)) return "";
  const after = made.filter((p) => edited.has(p.id));
  const out = live.length - made.length;
  if (after.length === made.length && out) {
    const withThem = live.every((p) => p.stage === "made" || p.stage === "printed") ? " and with the children" : "";
    return `${after.length} of ${live.length} copies ${s(after.length, "waits", "wait")} for approval after an edit; ${out} ${s(out, "is", "are")} approved${withThem}.`;
  }
  const fixed = made.filter((p) => !mayEdit(kind, p));
  const can = made.length - fixed.length;
  const name = (p: PaperListRow) => (p.child_id && names.get(p.child_id)) || (p.roll_no ? `roll ${p.roll_no}` : p.qr);
  const wait = `${made.length} ${s(made.length, "copy waits", "copies wait")} for your approval`;
  if (!fixed.length) return `${wait} and can be edited while ${s(made.length, "it waits", "they wait")}.`;
  const why = fixed.length <= 2 ? `${fixed.map((p) => `${name(p)}'s`).join(" and ")} ${s(fixed.length, "is a library worksheet", "are library worksheets")} and cannot` : `${fixed.length} are library worksheets and cannot`;
  return can ? `${wait}: ${can} can be edited while ${s(can, "it waits", "they wait")}; ${why}.` : `${wait}. ${why}.`.replace(/\. (\w)/, (_, c: string) => `. ${c.toUpperCase()}`);
}

/** A class copy changed after it was made, said on its own assessment (S21 state 4): it has not moved, and it waits. Nothing when none was. */
export function changedLine(kind: string, live: readonly PaperListRow[], edited: ReadonlySet<string>, names: ReadonlyMap<string, string>): string {
  const after = live.filter((p) => p.stage === "made" && edited.has(p.id));
  if (!after.length || !["practice", "assessment", "evaluation"].includes(kind)) return "";
  const name = (p: PaperListRow) => `${(p.child_id && names.get(p.child_id)) || (p.roll_no ? `Roll ${p.roll_no}` : p.qr)}'s`;
  const who = after.length <= 2 ? `${after.map(name).join(" and ")} ${s(after.length, "copy", "copies")}` : `${after.length} copies`;
  return `${who} ${s(after.length, "was", "were")} changed: ${s(after.length, "it stays", "they stay")} in this class ${kind} and ${s(after.length, "waits", "wait")} for your approval.`;
}

/** Roll numbers as a person says them: "roll 2, rolls 5 to 12". Four or more in a row are said by their ends (page check 93: twelve numbers
 *  stood as one line); a copy with no roll number is said by its code. */
export function rollsSaid(cs: readonly { roll_no: string | null; qr: string }[]): string {
  const said: string[] = [];
  for (let i = 0; i < cs.length; ) {
    let j = i;
    while (j + 1 < cs.length && cs[j].roll_no && Number(cs[j + 1].roll_no) === Number(cs[j].roll_no) + 1) j++;
    if (j - i >= 3) said.push(`rolls ${cs[i].roll_no} to ${cs[j].roll_no}`);
    else for (let k = i; k <= j; k++) said.push(cs[k].roll_no ? `roll ${cs[k].roll_no}` : cs[k].qr);
    i = j + 1;
  }
  return said.join(", ");
}
