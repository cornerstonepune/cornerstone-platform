import { sql } from "./db";

// "Taught as" (handoff docs/loop/handoff/taught-as.md): an objective's new wording beside the topic names educators taught it under. Those names are the
// skill map's (e.g. "2-digit + 2-digit"), reached through the objective's live question links, so nothing new is stored.
// A name equal to the objective's own title is left out; none left gives null. `alias` is the learning_objective's alias.
export const taughtAs = (alias: string) => sql`(
  select string_agg(distinct s.name, ' · ' order by s.name)
  from question_objective q
  join skill s on s.tenant_id = q.tenant_id and s.code = q.skill_set_code
  where q.tenant_id = ${sql(alias)}.tenant_id and q.lo_code = ${sql(alias)}.code and q.status = 'live'
    and lower(s.name) <> lower(${sql(alias)}.title))`;
