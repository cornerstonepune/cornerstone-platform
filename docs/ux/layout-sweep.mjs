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
import { createHash } from "node:crypto";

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
// --patient: the small staging box only (layout.yml). Everything shares its 2 GB: the Question bank's pictures, drawn ten at once,
// stalled it for two minutes in each sweep (22 Dec 2026, now one at a time). A page that could not load is opened again, three times at most, 45 s apart: one that then loads
// is said in the log as slow and is not a break; one that still fails is. The pull request walk and live never pass it.
const patient = process.argv.includes("--patient");
// --tabs N: that many pages open at once (bin/ci-walk, where a runner holds nothing but this school). Most of a sweep is waiting for a page to
// settle, so side by side it is as careful and takes a fraction of the time. Never on live, never on the small staging box: one at a time.
const tabs = live || patient ? 1 : Math.max(1, Number(arg("--tabs", "1")));
// Side by side, a heavy page can run past the 7 s statement timeout only because its neighbours were loading (/make, 29 Dec 2026). So with tabs a page
// that could not load is opened once more, 15 s later: if it then loads the run says so as a warning, and if it still fails it is a break.
const second = patient ? { tries: 3, wait: 45000 } : { tries: tabs > 1 ? 1 : 0, wait: 15000 };
const check = readFileSync(path.join(here, "layout-check.js"), "utf8");
// what looks careless though nothing is broken (docs/ux/polish-check.js): its certain rules are breaks, the rest are counted at the end
const polish = readFileSync(path.join(here, "polish-check.js"), "utf8");
const careless = new Map();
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

/** A page's screenshot file name. A practice paper's address holds its whole list of areas (28 Dec 2026: over the 255 characters a file
 *  name may have, so saving failed and hid the break itself): a long one is cut, with a short hash so two never share a file. */
function shotName(url, width) {
  const words = url.replace(/^\//, "").replace(/[^\w-]+/g, "_") || "home";
  return `${words.length > 120 ? `${words.slice(0, 120)}-${createHash("sha256").update(url).digest("hex").slice(0, 8)}` : words}-${width}.png`;
}

const results = {};
let breaks = 0;
// a figure shown on several pages is one figure (ADR 0330, docs/figures.md): every [data-figure] of the sweep, key → value → the pages that said it
const figures = new Map();
const figuresOn = (page) => page.$$eval("[data-figure]", (els) => els.map((e) => [e.dataset.figure, e.dataset.figureValue]));
const said = (map, key, value, url) => {
  const by = map.get(key) ?? map.set(key, new Map()).get(key);
  by.set(value, (by.get(value) ?? new Set()).add(url));
};
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const first = await ctx.newPage();

// the staff sign-in form (app/login)
if (email) {
  await first.goto(`${base}/login`);
  await first.getByLabel("School email").fill(email);
  await first.getByLabel("Password", { exact: true }).fill(password);
  await Promise.all([first.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000, waitUntil: "commit" }), first.locator("form").getByRole("button", { name: "Sign in", exact: true }).click()]);
}

const seen = new Map(); // a link's address -> the page it was seen on: of several, the first in the routes' own order, whichever tab ended first
const order = new Map();
/** The addresses seen, in the order one tab would have met them: the page a [param] route is opened at must not depend on which tab won. */
const met = () => [...seen.keys()].sort((x, y) => order.get(x) - order.get(y));
function meet(href, url, at) {
  if (href === url) return; // a page's link to itself (the not-found page's own frame) is not a page linking to it
  if (seen.has(href) && order.get(href) <= at) return;
  seen.set(href, url);
  order.set(href, at);
}
// the h1 of app/error.tsx and app/not-found.tsx; "Reload this page" is the error page's own heading
const FAILED = /^(This page could not load|This page could not be found|Reload this page)/;
/** Open a page and wait until it stops changing (a streamed page fills in after its title). */
// Live crawl rule (17 Dec 2026, live down 18:15-18:30 UTC under a sweep plus a crawl): one page at a time, 2 s apart, and a
// page that could not load means wait 30 s; three in a row and the sweep stops, so a crawl never keeps a sick site down.
let failedInARow = 0;
async function settle(url, page = first) {
  if (live) await page.waitForTimeout(failedInARow ? 30000 : 2000);
  const res = await page.goto(base + url, { waitUntil: "domcontentloaded", timeout: 60000 });
  if (live) {
    const sick = (res?.status() ?? 0) >= 500 || (await page.getByText("could not load").count()) > 0;
    failedInARow = sick ? failedInARow + 1 : 0;
    if (failedInARow >= 3) {
      console.log("live is failing pages: the sweep stops here so it does not add to the load");
      process.exit(2);
    }
  }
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
async function measure(route, url, page, at) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    let r;
    try {
      let status = await settle(url, page);
      for (let again = 1; again <= second.tries && (status >= 500 || /^This page could not load/.test(await page.locator("h1").first().innerText({ timeout: 5000 }).catch(() => ""))); again++) {
        console.log(`${String(width).padStart(4)}     ${url}  slow server: did not load, opened again (${again} of ${second.tries})`);
        if (tabs > 1) console.log(`::warning::${url} did not load at ${width} px while other pages were loading; opened once more`);
        await page.waitForTimeout(second.wait);
        status = await settle(url, page);
      }
      await page.addScriptTag({ content: check });
      r = await page.evaluate(() => window.__layoutCheck(window));
      if (width >= 1024 && !url.startsWith("/parent")) {
        await page.addScriptTag({ content: polish });
        const p = await page.evaluate(() => window.__polishCheck(window));
        r.polish = p.faults;
        for (const f of p.faults) careless.set(f.rule, (careless.get(f.rule) ?? new Set()).add(url));
        r.breaks.push(...p.breaks.map((f) => ({ kind: `polish ${f.rule}`, where: f.where, text: f.text })));
      }
      r.status = status;
      r.at = new URL(page.url()).pathname; // where it landed (a refusal or a sign-in sends it elsewhere)
      r.h1 = await page.locator("h1").first().innerText().catch(() => "");
      // the role walk (ADR 0275): a page that failed is a break too — a server error, the error page (app/error.tsx), or a
      // page that is not there (a link on another page that leads nowhere). A refusal (/refused) is the role's answer, not a break.
      // "could not be found" counts only where a page links to it (decided after the sweep: `seen`); a route opened from the
      // file list that is not this person's (an educator with no voice notes on /notes) is a refusal, not a break
      if ((status ?? 0) >= 500 || FAILED.test(r.h1)) r.breaks.push({ kind: /could not be found/.test(r.h1) ? "not-found" : "page-failed", where: url, text: `${status} ${r.h1}`.trim() });
      if (r.status < 400) (await figuresOn(page)).forEach(([key, value]) => said(figures, key, value, url));
      for (const [i, h] of (await page.$$eval('a[href^="/"]', (as) => as.map((a) => a.getAttribute("href").split(/[?#]/)[0]))).entries()) meet(h, url, at + Math.min(i, 9999) / 1e4);
      if (r.breaks.length) {
        await page.addStyleTag({ content: "[data-layout-break]{outline:3px solid #d00 !important;outline-offset:-1px}" });
        const name = shotName(url, width);
        await page.screenshot({ path: path.join(out, name), fullPage: true });
        r.shot = name;
      }
    } catch (e) {
      r = { error: String(e).slice(0, 300), breaks: [{ kind: "did-not-load", where: url, text: String(e).slice(0, 80) }] };
    }
    (results[route] ??= { url })[width] = r;
    breaks += r.breaks.length;
    console.log(`${String(width).padStart(4)} ${String(r.breaks.length).padStart(3)} ${url}${r.breaks.length ? "  " + [...new Set(r.breaks.map((x) => x.kind))].join(",") : ""}`);
    // on live a break's text can hold a parent's or child's name: the log (kept by Actions) gets the place only, the screenshots keep the rest
    for (const x of r.breaks.slice(0, 8)) console.log(`        ${x.kind}: ${x.where}${live ? "" : ` — ${x.text}`}`);
  }
}
let turn = 0;
/** Measure these [route, address] pairs, `tabs` at a time, each tab a page of the same signed-in browser. */
async function together(pairs) {
  const queue = pairs.map((p) => [...p, turn++]);
  const pages = [first];
  while (pages.length < Math.min(tabs, queue.length)) pages.push(await ctx.newPage());
  await Promise.all(pages.map(async (page) => {
    for (let next = queue.shift(); next; next = queue.shift()) await measure(next[0], next[1], page, next[2]);
  }));
  for (const p of pages.slice(1)) await p.close();
}
async function sweep(routes) {
  await together(routes.filter((r) => !r.includes("[")).map((r) => [r, r]));
  // a [param] route opens at an address another page links to; the pages opened here may link to the ones still without one, so again until none is found
  let left = routes.filter((r) => r.includes("["));
  while (left.length) {
    const known = met();
    const found = left.map((r) => [r, known.find((h) => new RegExp("^" + r.replace(/\[[^\]]+\]/g, "[^/]+") + "$").test(h))]).filter(([, url]) => url);
    if (!found.length) break;
    await together(found);
    left = left.filter((r) => !found.some(([f]) => f === r));
  }
  for (const r of left) results[r] = { url: null, note: "no link to it found on the other pages" };
}

await sweep(staffRoutes);

// one figure said with two values: the pages do not read it from its one home. A figure can also have changed while the sweep ran, so the
// pages that differ are opened again, one after the other, before it is called a break. On live the log says which pages, never the value.
for (const [key, by] of [...figures].filter(([, v]) => v.size > 1)) {
  const again = new Map();
  await first.setViewportSize({ width: widths[0], height: 900 });
  for (const url of [...by.values()].map((urls) => [...urls][0])) {
    await settle(url);
    for (const [k, value] of await figuresOn(first)) if (k === key) said(again, key, value, url);
  }
  if ((again.get(key)?.size ?? 0) < 2) continue;
  const where = [...again.get(key)].map(([value, urls]) => `${live ? "one value" : value} on ${[...urls].join(", ")}`).join("; ");
  breaks++;
  const at = (results.figures ??= { url: "figures" });
  (at[widths[0]] ??= { breaks: [] }).breaks.push({ kind: "figure-differs", where: key, text: where });
  if (tabs === 1) console.log(`broken: ${widths[0]} figures figure-differs: ${key} — ${where}`); // with tabs the loop at the end prints it
}
console.log(`${figures.size} figures read, each on ${[...figures.values()].map((by) => new Set([...by.values()].flatMap((u) => [...u])).size).reduce((a, n) => Math.max(a, n), 0)} pages at most`);

// the parent pages, as one family sees them (Families › family › See as parent: read-only, ends with Stop viewing)
if (parentRoutes.length && !live && !process.argv.includes("--staff-only")) {
  // a family's own page
  await settle("/setup/families");
  const family = met().find((h) => /^\/setup\/families\/[0-9a-f-]{36}$/.test(h));
  if (family) {
    await first.setViewportSize({ width: 1440, height: 900 });
    await settle(`${family}?tab=details`);
    const button = first.getByRole("button", { name: /^See as parent/ }).first();
    if (await button.count()) {
      await Promise.all([first.waitForURL(/\/parent/, { timeout: 30000 }).catch(() => {}), button.click()]);
      await sweep(parentRoutes);
    } else results["/parent"] = { note: `no See as parent on ${family}` };
  } else results["/parent"] = { note: "no family page found to See as parent from" };
}
await b.close();

// a "not found" no page links to is no one's broken link: dropped (the walk's role walk, ADR 0275)
for (const r of Object.values(results)) for (const w of widths) {
  const m = r[w];
  if (!m?.breaks?.length) continue;
  const kept = m.breaks.filter((x) => x.kind !== "not-found" || seen.has(r.url));
  for (const x of kept) if (x.kind === "not-found") x.text += ` (linked from ${seen.get(r.url)})`;
  breaks -= m.breaks.length - kept.length;
  if (kept.length < m.breaks.length) console.log(`${String(w).padStart(4)} not found, linked from no page (not a break): ${r.url}`);
  m.breaks = kept;
  for (const x of tabs > 1 ? kept : []) console.log(`broken: ${w} ${r.url} ${x.kind}: ${x.where} — ${x.text}`); // bin/ci-walk prints these last
}

writeFileSync(path.join(out, "layout.json"), JSON.stringify({ base, at: new Date().toISOString(), breaks, results }, null, 1));
console.log("\nlooks careless (docs/ux/polish-check.js; counted, not a break):");
for (const [rule, urls] of [...careless].sort((x, y) => y[1].size - x[1].size)) console.log(`  ${rule}: ${urls.size} pages, such as ${[...urls].slice(0, 3).join(" ")}`);
const pages = Object.values(results).filter((r) => widths.some((w) => r[w]?.breaks?.length)).length;
console.log(`\n${breaks} breaks on ${pages} pages (${Object.keys(results).length} routes, widths ${widths.join(", ")})`);
process.exit(breaks ? 1 : 0);
