#!/usr/bin/env node
// The layout sweep (ADR 0251): sign in, open every console page at 1440 px and 390 px, run docs/ux/layout-check.js on it,
// and fail on any break a person would see (overlap, clipped or spilling text, a page or table wider than its box, a number,
// date or header wrapped). Then "See as parent" on one family and the same for every parent page.
// Reads only, except the one See-as-parent press (a read-only parent view, ADR 0172). On live pass --live: no See-as-parent
// press (GET only after the sign-in), one page at a time with a pause between, one page per route. Run from apps/web:
//   cd apps/web && LAYOUT_EMAIL=… LAYOUT_PASSWORD=… node ../../docs/ux/layout-sweep.mjs --base https://<staging> [--routes /fees,/my-day] [--out <dir>]
// Writes <out>/layout.json and, for each page with a break, <out>/<route>-<width>.png with the breaks outlined. Exit 1 on any break.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(path.join(process.cwd(), "package.json"));
const { chromium } = require("playwright");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const here = path.dirname(new URL(import.meta.url).pathname);
const base = arg("--base", "http://localhost:3100").replace(/\/$/, "");
const email = arg("--email", process.env.LAYOUT_EMAIL ?? "");
const password = process.env.LAYOUT_PASSWORD ?? "";
const out = path.resolve(arg("--out", "layout-out"));
const widths = arg("--widths", "1440,390").split(",").map(Number);
// live: the school's own database (Supabase, disk IO budget): nothing but page reads, spaced out (button-sweep note, 11 Dec)
const live = process.argv.includes("--live");
const check = readFileSync(path.join(here, "layout-check.js"), "utf8");
mkdirSync(out, { recursive: true });

// every page.tsx under apps/web/app, as its route; a [param] route is opened at the first matching link found on another page
const SKIP = /^\/(login|refused|api|worksheets\/\[qr\])|\/print$|^\/parent\/(sign-in|link)/;
function routesOf(dir, pre = "") {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    if (!statSync(p).isDirectory()) return n === "page.tsx" ? [pre || "/"] : [];
    return routesOf(p, pre + (/^\(.*\)$/.test(n) ? "" : `/${n}`));
  });
}
const all = routesOf(path.resolve(here, "../../apps/web/app")).filter((r) => r !== "/" && !SKIP.test(r)).sort();
const only = arg("--routes")?.split(",");
const staffRoutes = (only ?? all).filter((r) => !r.startsWith("/parent"));
const parentRoutes = (only ?? all).filter((r) => r.startsWith("/parent"));

const results = {};
let breaks = 0;
let fails = 0; // live: pages that failed in a row
let stopped = ""; // live: why the sweep stopped early
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();

// the staff sign-in form (app/login)
if (email) {
  await page.goto(`${base}/login`);
  await page.getByLabel("School email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000, waitUntil: "commit" }), page.locator("form").getByRole("button", { name: "Sign in", exact: true }).click()]);
}

const seen = new Set();
/** Open a page and wait until it stops changing (a streamed page fills in after its title). */
async function settle(url) {
  if (live) await page.waitForTimeout(2500); // live: one page at a time, never closer than 2 s (stability thread, 17 Dec 18:15 UTC outage)
  const res = await page.goto(base + url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector("h1", { timeout: 30000 }).catch(() => {});
  let last = -1;
  for (let i = 0, stable = 0; i < 60 && stable < 3; i++) {
    await page.waitForTimeout(500);
    const n = await page.evaluate(() => (document.querySelector('[aria-busy="true"], .animate-pulse') ? -2 : document.body.innerHTML.length));
    stable = n >= 0 && n === last ? stable + 1 : 0;
    last = n;
  }
  return res?.status();
}
async function measure(route, url) {
  for (const width of widths) {
    if (stopped) return;
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    let r;
    try {
      const status = await settle(url);
      await page.addScriptTag({ content: check });
      r = await page.evaluate(() => window.__layoutCheck(window));
      r.status = status;
      r.at = new URL(page.url()).pathname; // where it landed (a refusal or a sign-in sends it elsewhere)
      r.h1 = await page.locator("h1").first().innerText().catch(() => "");
      for (const h of await page.$$eval('a[href^="/"]', (as) => as.map((a) => a.getAttribute("href").split(/[?#]/)[0]))) seen.add(h);
      if (r.breaks.length) {
        await page.addStyleTag({ content: "[data-layout-break]{outline:3px solid #d00 !important;outline-offset:-1px}" });
        const name = `${url.replace(/^\//, "").replace(/[^\w-]+/g, "_") || "home"}-${width}.png`;
        await page.screenshot({ path: path.join(out, name), fullPage: true });
        r.shot = name;
      }
    } catch (e) {
      r = { error: String(e).slice(0, 300), breaks: [{ kind: "did-not-load", where: url, text: String(e).slice(0, 80) }] };
    }
    // live backs off: a page that failed (no answer, a 5xx, or the "could not load" page) waits 30 s; three in a row stop the sweep
    if (live) {
      const failed = r.error || (r.status ?? 0) >= 500 || /could not load|^Reload this page$/i.test(r.h1 ?? "");
      fails = failed ? fails + 1 : 0;
      if (fails >= 3) stopped = `stopped at ${url}: three pages in a row failed, live is not well`;
      else if (failed) await page.waitForTimeout(30000);
    }
    (results[route] ??= { url })[width] = r;
    breaks += r.breaks.length;
    console.log(`${String(width).padStart(4)} ${String(r.breaks.length).padStart(3)} ${url}${r.breaks.length ? "  " + [...new Set(r.breaks.map((x) => x.kind))].join(",") : ""}`);
    // on live a break's text can hold a parent's or child's name: the log (kept by Actions) gets the place only, the screenshots keep the rest
    for (const x of r.breaks.slice(0, 8)) console.log(`        ${x.kind}: ${x.where}${live ? "" : ` — ${x.text}`}`);
  }
}
async function sweep(routes) {
  for (const r of routes.filter((r) => !r.includes("["))) await measure(r, r);
  for (const r of routes.filter((r) => r.includes("["))) {
    if (stopped) return;
    const re = new RegExp("^" + r.replace(/\[[^\]]+\]/g, "[^/]+") + "$");
    const url = [...seen].find((h) => re.test(h));
    if (url) await measure(r, url);
    else results[r] = { url: null, note: "no link to it found on the other pages" };
  }
}

await sweep(staffRoutes);

// the parent pages, as one family sees them (Families › family › See as parent: read-only, ends with Stop viewing)
if (parentRoutes.length && !live) {
  // a family's own page (Families names each family by its open key, family:<id>)
  await settle("/setup/families");
  const key = await page.locator('[data-open-key^="family:"]').first().getAttribute("data-open-key").catch(() => null);
  const family = key ? `/setup/families/${key.slice("family:".length)}` : [...seen].find((h) => /^\/setup\/families\/[0-9a-f-]{36}$/.test(h));
  if (family) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await settle(family);
    const button = page.getByRole("button", { name: /^See as parent/ }).first();
    if (await button.count()) {
      await Promise.all([page.waitForURL(/\/parent/, { timeout: 30000 }).catch(() => {}), button.click()]);
      await sweep(parentRoutes);
    } else results["/parent"] = { note: `no See as parent on ${family}` };
  } else results["/parent"] = { note: "no family page found to See as parent from" };
}
await b.close();

writeFileSync(path.join(out, "layout.json"), JSON.stringify({ base, at: new Date().toISOString(), breaks, results }, null, 1));
const pages = Object.values(results).filter((r) => widths.some((w) => r[w]?.breaks?.length)).length;
console.log(`\n${breaks} breaks on ${pages} pages (${Object.keys(results).length} routes, widths ${widths.join(", ")})`);
if (stopped) console.log(stopped);
process.exit(stopped ? 2 : breaks ? 1 : 0);
