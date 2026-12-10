/**
 * ADR 0215 — No page reads the question bank (`item`, 137 MB on live) whole. Live is a Micro database: its disk may read
 * 261 MB/s only in short bursts and 11 MB/s once its allowance is spent, and a table bigger than a quarter of its cache is
 * never kept in it, so every page that scanned `item` read it from disk again. On 10 Dec 2026 such pages (Library, Question
 * bank, Worksheet taxonomy…) spent the allowance and every other page then failed ("This page could not load").
 *
 * Every page is opened as a coordinator; every statement it sends (postgres.js `debug`, noted by the run's test hooks,
 * lib/test-hooks.ts) is explained with its own values, and no plan may hold a Seq Scan on `item`. Pages that still do are
 * listed in STILL_SCANS, to be fixed: the list may only shrink (a page that no longer scans must leave it).
 */
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import postgres from "postgres";

type PlanNode = { "Node Type": string; "Relation Name"?: string; "Plan Rows"?: number; Plans?: PlanNode[] };
type Said = { query: string; params: unknown[] };

const BIG = new Set(["item"]);
// The pages that still read `item` whole (10 Dec 2026), each to be fixed and then removed from here.
const STILL_SCANS: string[] = [];

// every page.tsx under app/(app) with no [param] in its path, as its route
function routesOf(dir: string, pre = ""): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    if (!statSync(p).isDirectory()) return n === "page.tsx" ? [pre || "/"] : [];
    if (n.startsWith("[")) return [];
    return routesOf(p, pre + (/^\(.*\)$/.test(n) ? "" : `/${n}`));
  });
}
const ROUTES = routesOf(path.join(__dirname, "..", "app", "(app)")).filter((r) => r !== "/" && !/\/print$/.test(r)).sort();

const plans = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false });
test.afterAll(() => plans.end());

// How many of `item`'s rows a plan fetches from the table itself: a Seq Scan reads them all; an index (or bitmap) scan reads its
// rows from the table once for each row of the outer side of the Nested Loop above it. An index-only scan reads no table row.
const HEAP_ROWS_LIMIT = 5_000;
function heapReads(n: PlanNode, times = 1): string[] {
  const own =
    n["Relation Name"] && BIG.has(n["Relation Name"])
      ? n["Node Type"] === "Seq Scan"
        ? ["Seq Scan on item"]
        : ["Index Scan", "Bitmap Heap Scan"].includes(n["Node Type"]) && (n["Plan Rows"] ?? 0) * times > HEAP_ROWS_LIMIT
          ? [`${n["Node Type"]} on item, ~${Math.round((n["Plan Rows"] ?? 0) * times)} rows`]
          : []
      : [];
  const kids = n.Plans ?? [];
  if (n["Node Type"] === "Nested Loop" && kids.length === 2)
    return [...own, ...heapReads(kids[0], times), ...heapReads(kids[1], times * Math.max(1, kids[0]["Plan Rows"] ?? 1))];
  return [...own, ...kids.flatMap((k) => heapReads(k, times))];
}

test("no page reads the question bank whole", async ({ page }) => {
  test.setTimeout(20 * 60_000);
  const scanning: Record<string, string[]> = {};
  let explained = 0;
  const unexplained: string[] = [];
  await page.request.get("/api/test-hooks");
  for (const route of ROUTES) {
    await page.request.get(route, { timeout: 60_000 }).catch(() => {});
    const { said } = (await (await page.request.get("/api/test-hooks")).json()) as { said: Said[] };
    for (const s of said) {
      if (!/^\s*(select|with)\b/i.test(s.query)) continue;
      const row = await plans.unsafe(`explain (format json) ${s.query}`, s.params as never[]).catch((e: Error) => {
        unexplained.push(`${route}: ${e.message}`);
        return null;
      });
      if (!row) continue;
      explained++;
      const reads = heapReads((row[0]["QUERY PLAN"] as { Plan: PlanNode }[])[0].Plan);
      if (reads.length) (scanning[route] ??= []).push(`${reads.join(", ")}: ${s.query.replace(/\s+/g, " ").slice(0, 140)}`);
    }
  }
  console.log(JSON.stringify({ explained, unexplained: unexplained.length, sample: unexplained.slice(0, 5), scanning }, null, 1));
  // the check sees the pages' statements: a run that explained almost none proves nothing
  expect(explained).toBeGreaterThan(unexplained.length * 10);
  expect(Object.keys(scanning).filter((r) => !STILL_SCANS.includes(r)), JSON.stringify(scanning, null, 1)).toEqual([]);
  expect(STILL_SCANS.filter((r) => !scanning[r]), "fixed: take these pages off STILL_SCANS").toEqual([]);
});
