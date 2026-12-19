import { cache } from "react";
import { unstable_cache } from "next/cache";
import { sql } from "./db";

export type Levels = { order: string[]; usual: string };

/** The school's levels, easiest first, and the one a paper is at when nothing says otherwise: rows of `difficulty` and
 *  the config row `level.usual`, never names in code (goals/b0c-levels-from-the-table.yaml). Read once a request. */
// kept 5 minutes across requests: seeded rows every page with a level asks for (19 Dec 2026, live database short of memory)
const levelsKept = unstable_cache(async (): Promise<Levels> => {
  const [r] = await sql<Levels[]>`
    select coalesce((select array_agg(code order by ord) from difficulty), '{}') as "order",
           (select value #>> '{}' from config where key = 'level.usual') as usual`;
  return r;
}, ["levels"], { revalidate: 300 });
export const levels = cache(() => levelsKept());
