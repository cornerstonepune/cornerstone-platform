#!/usr/bin/env node
// The UX sweep (ADR 0213): open every route at 1440 px and 390 px, run docs/ux/probe.js on it, and write the scores.
// Reads only: no clicks, no forms. Run from apps/web (it uses that folder's Playwright):
//   cd apps/web && node ../../docs/ux/sweep.mjs --base http://localhost:3100 --cookie "cs_staff=<value>" [--routes /my-day,/fees] [--out ../../docs/ux/scoreboard.json]
//   add --check to compare with the committed scoreboard instead of writing it: exits 1 if any page scored lower (the ratchet).
// The cookie is a session for a member of staff on that site (tests/global-setup.ts makes one for the local copy). For parent
// pages pass a parent session (`cs_parent=…`) and --routes /parent,…
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(path.join(process.cwd(), "package.json"));
const { chromium } = require("playwright");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const here = path.dirname(new URL(import.meta.url).pathname);
const base = arg("--base", "http://localhost:3100");
const cookie = arg("--cookie", process.env.UX_COOKIE ?? "");
const out = arg("--out", path.join(here, "scoreboard.json"));
const check = process.argv.includes("--check");
const widths = (arg("--widths", "1440,390")).split(",").map(Number);
const probe = readFileSync(path.join(here, "probe.js"), "utf8");

// every page.tsx under apps/web/app, as its route; a [param] route is opened at the first matching link found on another page
const SKIP = /^\/(login|refused|worksheets\/\[qr\])|\/print$/;
function routesOf(dir, pre = "") {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    if (!statSync(p).isDirectory()) return n === "page.tsx" ? [pre || "/"] : [];
    const seg = /^\(.*\)$/.test(n) ? "" : `/${n}`;
    return routesOf(p, pre + seg);
  });
}
const appDir = path.resolve(here, "../../apps/web/app");
const routes = arg("--routes") ? arg("--routes").split(",") : routesOf(appDir).filter((r) => r !== "/" && !SKIP.test(r)).sort();

const b = await chromium.launch();
const results = {};
const seen = new Set();
for (const width of widths) {
  const ctx = await b.newContext({ viewport: { width, height: width < 600 ? 844 : 900 } });
  if (cookie) {
    const [name, ...v] = cookie.split("=");
    await ctx.addCookies([{ name, value: v.join("="), url: base }]);
  }
  const page = await ctx.newPage();
  const fixed = routes.filter((r) => !r.includes("["));
  const dynamic = routes.filter((r) => r.includes("["));
  const resolved = {};
  const run = async (route, url) => {
    const t0 = Date.now();
    let r;
    try {
      const res = await page.goto(base + url, { waitUntil: "domcontentloaded", timeout: 45000 });
      await page.waitForSelector("main h1", { timeout: 30000 }).catch(() => {});
      const titleMs = Date.now() - t0;
      await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
      await page.addScriptTag({ content: probe });
      r = await page.evaluate((route) => window.__uxProbe(window, route), route);
      r.m.titleMs = titleMs;
      r.m.status = res?.status();
      if (titleMs > 2500) (r.fails[9] ??= []).push(`title shown after ${titleMs} ms`);
      r.passed = 12 - Object.keys(r.fails).length;
      for (const h of await page.$$eval('a[href^="/"]', (as) => as.map((a) => a.getAttribute("href").split("?")[0]))) seen.add(h);
    } catch (e) {
      r = { route, error: String(e).slice(0, 200), passed: 0, fails: { 0: ["did not load"] }, m: {} };
    }
    (results[route] ??= {})[width] = { url, passed: r.passed, fails: r.fails, h1: r.h1, m: r.m };
    console.log(`${String(width).padStart(4)} ${String(r.passed).padStart(2)}/12 ${url}${Object.keys(r.fails).length ? "  P" + Object.keys(r.fails).join(",P") : ""}`);
  };
  for (const r of fixed) await run(r, r);
  for (const r of dynamic) {
    const re = new RegExp("^" + r.replace(/\[[^\]]+\]/g, "[^/]+") + "$");
    const url = resolved[r] ?? [...seen].find((h) => re.test(h));
    if (!url) { (results[r] ??= {})[width] = { url: null, passed: null, fails: { 0: ["no link to it found on the other pages"] } }; continue; }
    resolved[r] = url;
    await run(r, url);
  }
  await ctx.close();
}
await b.close();

const pages = Object.keys(results).length;
const full = Object.values(results).filter((w) => widths.every((x) => w[x]?.passed === 12)).length;
const board = { date: new Date().toISOString(), base, widths, pages, at12: full, results };
if (check && existsSync(out)) {
  const old = JSON.parse(readFileSync(out, "utf8")).results ?? {};
  const worse = [];
  for (const [r, w] of Object.entries(results)) for (const x of widths) {
    const was = old[r]?.[x]?.passed, now = w[x]?.passed;
    if (typeof was === "number" && typeof now === "number" && now < was) worse.push(`${r} @${x}: ${was} → ${now} (${JSON.stringify(w[x].fails)})`);
  }
  console.log(`\n${full} of ${pages} pages at 12/12 on every width.`);
  if (worse.length) { console.error(`Scores went down:\n${worse.join("\n")}`); process.exit(1); }
} else {
  writeFileSync(out, JSON.stringify(board, null, 1) + "\n");
  console.log(`\n${full} of ${pages} pages at 12/12 on every width. Written ${out}`);
}
