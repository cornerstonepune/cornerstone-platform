import type postgres from "postgres";
import { TENANT_SLUG } from "./db";

/** What an error is, without what it says (ADR 0217): its class, a database error's SQLSTATE, and the first stack frame
 *  inside the website's own code. Never the message: it can carry a child's name. */
export function describeError(error: unknown): { name: string | null; code: string | null; frame: string | null } {
  if (!error || typeof error !== "object") return { name: null, code: null, frame: null };
  const e = error as { name?: unknown; code?: unknown; stack?: unknown; constructor?: { name?: string } };
  const name = typeof e.name === "string" && e.name ? e.name : (e.constructor?.name ?? null);
  const code = typeof e.code === "string" && /^[0-9A-Z]{5}$/.test(e.code) ? e.code : null;
  // the first line of a stack is "Name: message": skipped. A frame is "at fn (path:line:col)" or "at path:line:col"; only the
  // path and its numbers are kept, and only from the website's own files (not node_modules, not node: internals)
  const frames = typeof e.stack === "string" ? e.stack.split("\n").slice(1) : [];
  const own = frames
    .map((l) => {
      const t = l.trim().replace(/^at /, "");
      // "fn (path:line:col)": the path is inside the first " (" and the last ")" (a path may hold "(app)" itself)
      const at = t.endsWith(")") && t.includes(" (") ? t.slice(t.indexOf(" (") + 2, -1) : t;
      return /:\d+:\d+$/.test(at) ? at : null;
    })
    .find((f) => f && !f.includes("node_modules") && !f.startsWith("node:") && /\.(m?js|tsx?)(:\d+){2}$/.test(f));
  return { name: name ? name.slice(0, 80) : null, code, frame: own ? own.slice(-200) : null };
}

/** An error a page raised, by the page's pattern, for the live watcher (goals/p2-live-is-watched.yaml), with what kind of
 *  error it was (ADR 0217). No message: it can carry a child's name; Vercel's own log keeps it for an hour, found by the digest. */
export async function recordError(sql: postgres.Sql, route: string, kind: string, digest: string | null, error?: unknown): Promise<void> {
  const d = describeError(error);
  await sql`
    insert into web_error (tenant_id, route, kind, digest, name, code, frame)
    select id, ${route}, ${kind}, ${digest}, ${d.name}, ${d.code}, ${d.frame} from tenant where slug = ${TENANT_SLUG}`;
}
