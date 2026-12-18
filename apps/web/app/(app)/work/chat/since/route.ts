// The small poll an open Chat page makes every 4 seconds while it is visible (ADR 0260): which threads have a message newer than `after`.
// Same gate as the page (right `work`, pilot switch included); the database's `chat_since` answers only for threads the person may read.
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { requireRight } from "@/lib/rights";

export async function GET(req: Request): Promise<Response> {
  await requireStaff();
  if (!(await requireRight("work"))) return Response.json({ error: "Not yours to open." }, { status: 403 });
  const after = new Date(new URL(req.url).searchParams.get("after") ?? "");
  if (Number.isNaN(after.getTime())) return Response.json({ error: "Not a time." }, { status: 400 });
  const rows = await sql<{ thread_id: string; last_at: Date }[]>`select * from public.chat_since(${after.toISOString()}::timestamptz)`;
  return Response.json({ threads: rows.map((r) => ({ id: r.thread_id, at: r.last_at.toISOString() })) }, { headers: { "cache-control": "private, no-store" } });
}
