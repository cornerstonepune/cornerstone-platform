import { sql } from "@/lib/db";
import { sees, type Thing, type Who } from "@/lib/reach";
import { setKeySql, weekSql } from "@/lib/queries-papers";

/** Every printed copy of the assessment `key` (kind ~ class ~ week ~ set), whoever's: not only the ones this person sees, which is the
 *  point of asking. Void copies are left out. `children`: how many of them are a child's own. */
export async function copiesOf(key: string): Promise<{ id: string; child: boolean }[]> {
  const [kind, section, week, ...rest] = key.split("~");
  const set = rest.join("~");
  return sql<{ id: string; child: boolean }[]>`
    select si.id::text as id, si.child_id is not null as child
    from sheet_instance si join sheet_template t on t.id = si.sheet_template_id
    where si.print_status <> 'void' and coalesce(si.kind, 'earlier') = ${kind}
      and coalesce(si.section, (select sc.label from enrolment e join school_class sc on sc.id = e.class_id where e.child_id = si.child_id
                                order by (e.to_date is null) desc, e.to_date desc, e.from_date desc, e.id desc limit 1)) is not distinct from ${section || null}
      and ${weekSql("si", "t")} is not distinct from ${week || null}
      and ${setKeySql("si", "t")} is not distinct from ${set || null}`;
}

/** What a person must see to speak for the whole assessment: its class, and every copy of it. (A person's own reads show only the copies they see, so
 *  the class is asked too: an educator of another class who put in one child's paper does not speak for the others.) */
export async function thingsOf(key: string): Promise<{ things: Thing[]; children: number }> {
  const section = key.split("~")[1];
  const copies = await copiesOf(key);
  return { things: [...(section ? [{ section }] : []), ...copies.map((c) => ({ sheet: c.id }))], children: copies.filter((c) => c.child).length };
}

/** How many children's papers the assessment holds, when the person sees all of it (so may leave a question out of the marks of all of
 *  them, ADR 0168); null when some of it is not theirs. */
export async function childrenIfAll(me: Who, key: string): Promise<number | null> {
  const { things, children } = await thingsOf(key);
  return (await sees(me, things)) ? children : null;
}
