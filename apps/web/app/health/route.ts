import { rawSql } from "@/lib/db";

// Incident 2026-12-07: /login answered 200 for two hours while every page that reads the database failed, so the
// watch saw nothing. This door asks the database one value-less question through the website's own connection and
// answers 200 or 503. It says nothing else: no address, no error text, no data. Outside the sign-in (proxy.ts).
export const dynamic = "force-dynamic";

export async function GET() {
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 8_000));
  try {
    await Promise.race([rawSql`select 1 as ok`, timeout]);
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
