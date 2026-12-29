#!/usr/bin/env node
// The navigation map (docs/ux/nav/README.md): sign in as one role, open every page the role can reach by following links from its home,
// press every tab, fold, menu and window opener on it, and write down each place and each control. Nothing is judged here; score.py does that.
// For a local or CI copy only: it presses buttons. It never presses one that submits a form. Run from apps/web:
//   NAV_PASSWORD=… node ../../docs/ux/nav/crawl.mjs --base http://localhost:3100 --role founder --email walk.founder@example.test --out <dir>
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { READ, chromium, placer, routesOf, settle, signIn } from "./lib.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const base = arg("--base", "http://localhost:3100").replace(/\/$/, "");
const role = arg("--role", "founder");
const out = path.resolve(arg("--out", "nav-out"));
const lanes = Number(arg("--lanes", "3"));
const width = Number(arg("--width", "1440"));
const home = arg("--home", "/my-day");
mkdirSync(out, { recursive: true });
const routes = routesOf(path.resolve(process.cwd(), "app"));
const placeOf = placer(routes, base, home);

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width, height: width < 600 ? 844 : 900 } });
const first = await ctx.newPage();
await signIn(first, base, arg("--email", `walk.${role}@example.test`));
if (arg("--family")) { // the parent's own pages, seen through "See as parent"
  await first.goto(`${base}/setup/families/${arg("--family")}?tab=details`);
  await Promise.all([first.waitForURL(/\/parent/, { timeout: 60000 }), first.getByRole("button", { name: /^See as parent/ }).first().click()]);
}
await first.close();

const places = {};
// `--also a,b`: the example to open of a thing whose jobs need a state (a family that is late and has asked something), or the map tries a job the family it
// happened to open first cannot need. An example is still reached only by the links that lead to its kind of page.
const queue = [home, ...(arg("--also", "") ? arg("--also").split(",") : [])].map((url) => ({ place: placeOf(url), url }));
const known = new Set(queue.map((q) => q.place));
const add = (href) => {
  if (!href || !/^\//.test(href) || /^\/(api|login|logout|_next)|\/print|\/pdf|\.\w{2,4}$/.test(href)) return;
  const p = placeOf(href);
  if (p && !known.has(p)) { known.add(p); queue.push({ place: p, url: href }); }
};
if (process.argv.includes("--resume")) { // go on from a map that was cut short
  const was = JSON.parse(readFileSync(path.join(out, `map-${role}-${width}.json`), "utf8")).places;
  for (const [p, r] of Object.entries(was)) if (!r.error) { places[p] = r; known.add(p); }
  queue.splice(0, queue.length, ...queue.filter((q) => !places[q.place]));
  for (const r of Object.values(places)) for (const c of [...r.controls, ...r.opens.flatMap((o) => o.controls ?? [])]) add(c.href);
}
const shape = (c) => `${c.region}|${c.kind}|${c.row ? "row" : c.name}|${c.row ? c.name.replace(/\d+/g, "#").split(" ").slice(0, 2).join(" ") : ""}`;

async function visit(page, { place, url }) {
  const t0 = Date.now();
  const r = await page.goto(base + url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await settle(page);
  let at = await page.evaluate(READ);
  for (let again = 0; again < 2 && /could not load|^Reload this page/.test(at.title); again++) {
    await page.waitForTimeout(3000);
    await page.goto(base + url, { waitUntil: "domcontentloaded", timeout: 60000 });
    await settle(page);
    at = await page.evaluate(READ);
  }
  const landed = placeOf(page.url());
  const rec = (places[place] = { url, status: r?.status(), landed, ms: Date.now() - t0, ...at, opens: [] });
  for (const c of at.controls) add(c.href);
  if (landed !== place && landed && known.has(landed) && places[landed]) return;
  // press each opener once: of the same button on many rows, the first; at most 3 different ones per kind of row
  const tried = new Map();
  const todo = at.controls.filter((c) => {
    if (c.off || c.region === "menu" || (c.region === "bar" && place !== placeOf(home)) || /^(Back|Forward)$|^What ".*" means$/.test(c.name) || !["button", "tab", "fold"].includes(c.kind) || /sign out|stop viewing|record|microphone|print/i.test(c.name)) return false;
    const key = c.row ? `${c.region}|${c.kind}|row|${c.name.split(" ")[0].replace(/[\d#]+/g, "#").replace(/^#.*/, "#")}` : shape(c);
    const n = tried.get(key) ?? 0;
    tried.set(key, n + 1);
    return n < 1;
  }).slice(0, 45);
  // a list whose rows can be ticked: what a tick brings up (Print copies, Send) is seen by nobody who only reads the page
  const tick = at.controls.find((c) => c.row && c.type === "checkbox" && /^Choose /.test(c.name) && !c.off); // the table kit's own box, never a switch that saves
  if (tick) todo.unshift(tick);
  const before = new Set(at.controls.map(shape));
  let clean = true;
  for (const c of todo) {
    try {
      if (!clean) { await page.goto(base + url, { waitUntil: "domcontentloaded", timeout: 60000 }); await settle(page); await page.evaluate(READ); }
      const was = page.url();
      const el = page.locator(`[data-nav-i="${c.i}"]`).first();
      if ((await el.count()) === 0) { clean = false; continue; }
      await el.click({ timeout: 3000 });
      await page.waitForTimeout(200);
      await settle(page);
      clean = false;
      const now = await page.evaluate(READ);
      const fresh = now.controls.filter((x) => !before.has(shape(x)));
      rec.opens.push({ name: c.name, kind: c.kind, region: c.region, row: c.row, i: c.i, y: c.y, to: page.url() !== was ? placeOf(page.url()) : undefined, window: now.window, words: now.words, controls: fresh.slice(0, 80) });
      if (page.url() !== was) add(page.url().slice(base.length));
      for (const x of now.controls) add(x.href);
    } catch (e) {
      clean = false;
      rec.opens.push({ name: c.name, kind: c.kind, region: c.region, row: c.row, failed: String(e).split("\n")[0].slice(0, 120) });
    }
  }
}
let busy = 0;
await Promise.all(Array.from({ length: lanes }, async () => {
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  while (queue.length || busy) {
    const next = queue.shift();
    if (!next) { await new Promise((r) => setTimeout(r, 300)); continue; }
    busy++;
    try { await visit(page, next); } catch (e) { if (/has been closed|crashed/.test(String(e))) process.exit(3); places[next.place] = { url: next.url, error: String(e).slice(0, 200), controls: [], opens: [] }; }
    busy--;
    console.log(`${Object.keys(places).length}/${known.size} ${next.place}  ${places[next.place].controls.length} controls, ${places[next.place].opens.length} openers ${places[next.place].error ?? ""}`);
    writeFileSync(path.join(out, `map-${role}-${width}.json`), JSON.stringify({ role, width, home: placeOf(home), routes, places }));
  }
}));
await b.close();
const reached = new Set(Object.keys(places).map((p) => p.split("?")[0]));
console.log(`${Object.keys(places).length} places, ${reached.size} of ${routes.length} pages`);
