// Live health (17 Dec 2026): what the engine's one-minute pulse saw (engine/checks/pulse.py, GET /health/pulse), the pages
// that could not load (web_error), and the database's slowest work (pg_stat_statements). Times and counts only.
import { sql } from "@/lib/db";
import { engineGetWithin } from "@/lib/engine";

export type Slot = {
  at: string;
  samples: number;
  web_failed: number;
  web_p50: number | null;
  web_p95: number | null;
  db_p50: number | null;
  db_p95: number | null;
  db_max: number | null;
  engine_p95: number | null;
  engine_calls: number;
  conns_max: number;
  longest_s: number;
  jobs_max: number;
};
export type Sample = { at: string; db_ms: number | null; conns?: number; max_conns?: number; active?: number; longest_s?: number; jobs?: number; web_ms?: number; web_ok?: boolean };
export type Pulse = { last: Sample | null; every_s: number; slots: Slot[] };

/** The pulse of the last `hours` hours in hour slots; null when the engine does not answer within 4 s. */
export async function pulse(hours = 24): Promise<Pulse | null> {
  try {
    const res = await engineGetWithin(`/health/pulse?hours=${hours}&minutes=60`, 4_000);
    return res.ok ? ((await res.json()) as Pulse) : null;
  } catch {
    return null;
  }
}

export type Failed = { hour: string; route: string; kind: string; n: number };

/** The pages that could not load in the last `hours` hours, by hour, page and kind (lib/deadline.ts DatabaseSlow among them). */
export async function failed(hours = 24): Promise<Failed[]> {
  return sql<Failed[]>`
    select to_char(date_trunc('hour', created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:00:00"Z"') as hour,
           route, coalesce(name, kind) as kind, count(*)::int as n
    from web_error where created_at > now() - make_interval(hours => ${hours})
    group by 1, 2, 3 order by 1 desc, 4 desc`;
}

export type Slow = { query: string; calls: number; mean_ms: number; max_ms: number; total_s: number };

/** The database's costliest statements since its statistics were last reset; [] where the extension is not installed. */
export async function slowest(n = 15): Promise<Slow[]> {
  try {
    return await sql<Slow[]>`
      select left(regexp_replace(query, '\s+', ' ', 'g'), 140) as query, calls::int,
             round(mean_exec_time)::int as mean_ms, round(max_exec_time)::int as max_ms, round(total_exec_time / 1000)::int as total_s
      from extensions.pg_stat_statements
      where query not ilike '%pg_stat_statements%'
      order by total_exec_time desc limit ${n}`;
  } catch {
    return [];
  }
}
