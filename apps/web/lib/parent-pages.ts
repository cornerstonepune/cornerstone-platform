import { cache } from "react";
import { redirect } from "next/navigation";
import { sql, TENANT_SLUG } from "./db";

/** The parts of the parents' pages the school can switch off (Nimish, 28 Dec 2026): `messages` is Messages, "Tell the school" and every link to them;
 *  `progress` is Progress with the attendance and notes on it; `timetable` is the week. Home, fees, daycare, clubs and notices always show. */
export type ParentPart = "messages" | "progress" | "timetable";

/** The parts switched off now: config `parent.pages_off`, a list. No row, or an empty list: all of them show. */
export const pagesOff = cache(async (): Promise<ReadonlySet<ParentPart>> => {
  const [row] = await sql<{ off: ParentPart[] }[]>`
    select value as off from config where key = 'parent.pages_off' and tenant_id = (select id from tenant where slug = ${TENANT_SLUG})`;
  return new Set(Array.isArray(row?.off) ? row.off : []);
});

/** A page's or an action's check, after the parent's own: a part that is switched off leads Home, by any link or saved address. */
export async function partOn(part: ParentPart): Promise<void> {
  if ((await pagesOff()).has(part)) redirect("/parent");
}
