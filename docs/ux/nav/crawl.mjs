#!/usr/bin/env node
// The navigation map (docs/ux/nav/README.md): sign in as one role, open every page the role can reach by following links from its home,
// press every tab, fold, menu and window opener on it, and write down each place and each control. Nothing is judged here; score.py does that.
// For a local or CI copy only: it presses buttons. It never presses one that submits a form. Run from apps/web:
//   NAV_PASSWORD=… node ../../docs/ux/nav/crawl.mjs --base http://localhost:3100 --role founder --email walk.founder@example.test --out <dir>
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(path.join(process.cwd(), "package.json"));
const { chromium } = require("playwright");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const base = arg("--base", "http://localhost:3100").replace(/\/$/, "");
const role = arg("--role", "founder");
const out = path.resolve(arg("--out", "nav-out"));
const lanes = Number(arg("--lanes", "3"));
const width = Number(arg("--width", "1440"));
const home = arg("--home", "/my-day");
if (/cornerstoneschool\.in|supabase|vercel/.test(base)) throw new Error("the map presses buttons: never on the live site");
mkdirSync(out, { recursive: true });

const appDir = path.resolve(process.cwd(), "app");
const routes = (function walk(dir, pre = "") {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    if (!statSync(p).isDirectory()) return n === "page.tsx" ? [pre || "/"] : [];
    return walk(p, pre + (/^\(.*\)$/.test(n) ? "" : `/${n}`));
  });
})(appDir).sort((a, b) => a.split("[").length - b.split("[").length);
const res = routes.map((r) => [r, new RegExp("^" + r.replace(/\[[^\]]+\]/g, "[^/]+") + "$")]);

// a place is a route and the parts of the query that change what the page is (a tab, a view, an open window), never a filter's value
const FIXED = new Set(["tab", "view", "show", "section"]);
const ONE = new Set(["drawer", "t", "r", "with", "cls", "set", "topic", "preview", "make", "item", "approve"]); // opens one thing: which one does not matter
export function placeOf(href) {
  const u = new URL(href, base);
  const r = res.find(([, re]) => re.test(u.pathname))?.[0];
  if (!r) return null;
  const q = [];
  const over = u.searchParams.has("drawer") || (u.searchParams.get("open") ?? "").includes(":"); // a window is the same one whichever filter was on behind it
  for (const [k, v] of u.searchParams) {
    if (over && (k === "show" || k === "view")) continue;
    if (FIXED.has(k)) q.push(`${k}=${/^[a-z-]{1,24}$/i.test(v) ? v : "*"}`);
    else if (ONE.has(k)) q.push(`${k}=${/^(new|email|sheet)$/.test(v) ? v : "*"}`);
    else if (k === "open") q.push(`open=${v.split(":")[0].slice(0, 20)}${v.includes(":") ? ":*" : ""}`);
  }
  return r + (q.length ? "?" + q.sort().join("&") : "");
}

// every control a person can see, with where it sits
const READ = () => {
  const dlg = [...document.querySelectorAll("dialog[open], [role=dialog], [role=menu], [role=listbox]")].filter((d) => d.checkVisibility()).pop();
  const seen = (el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && el.getClientRects().length > 0;
  const words = (s) => (s ?? "").replace(/\s+/g, " ").trim();
  const name = (el) => {
    const by = el.getAttribute("aria-labelledby");
    const lab = el.labels?.length ? words([...el.labels].map((l) => l.innerText).join(" ")) : "";
    return words(el.getAttribute("aria-label") || (by && by.split(" ").map((i) => document.getElementById(i)?.innerText ?? "").join(" ")) || lab || el.innerText || el.getAttribute("title") || el.getAttribute("placeholder") || el.getAttribute("name")).slice(0, 90);
  };
  const region = (el) => el.closest("dialog, [role=dialog], [role=menu]") ? "window" : el.closest("[data-rail], [data-rail-box]") ? "menu" : el.closest("main") ? (el.closest(".b-tabs, [role=tablist]") ? "tabs" : el.closest("[data-panel]") ? "panel" : "page") : el.closest("header") ? "bar" : "frame";
  const modal = [...document.querySelectorAll("dialog:modal")].pop(); // what sits behind a window cannot be pressed
  const list = [];
  let i = 0;
  for (const el of document.querySelectorAll("a[href], button, summary, select, textarea, input:not([type=hidden]), [role=tab], [role=menuitem]")) {
    if (!seen(el) || (modal && !modal.contains(el))) continue;
    el.setAttribute("data-nav-i", String(++i));
    const b = el.getBoundingClientRect();
    const tag = el.tagName.toLowerCase();
    const form = el.form ?? el.closest("form");
    list.push({
      i, tag, name: name(el), region: region(el), href: tag === "a" ? el.getAttribute("href") : undefined, blank: el.target === "_blank" || undefined,
      kind: tag === "a" ? "link" : el.getAttribute("role") === "tab" ? "tab" : tag === "summary" ? "fold" : tag === "button" ? (el.type === "submit" && form ? "submit" : "button") : "field",
      pop: el.getAttribute("aria-haspopup") || (el.hasAttribute("aria-expanded") ? "expand" : undefined), type: tag === "input" ? el.type : undefined,
      off: el.disabled || el.getAttribute("aria-disabled") === "true" || undefined,
      row: !!el.closest("tbody tr, [role=row], li"), y: Math.round(b.top + scrollY), h: Math.round(b.height), icon: !words(el.innerText) || undefined, on: el.getAttribute("aria-current") || el.getAttribute("aria-selected") || undefined,
    });
  }
  const scope = dlg ?? document.querySelector("main") ?? document.body;
  const text = words(scope.innerText);
  let first = 0;
  const w = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const p = w.currentNode.parentElement;
    if (!p || !words(w.currentNode.data) || !seen(p)) continue;
    const r = p.getBoundingClientRect();
    if (r.top + scrollY < innerHeight) first += words(w.currentNode.data).split(" ").length;
  }
  return { title: words(document.querySelector("h1")?.innerText), window: dlg ? words(dlg.querySelector("h1,h2,h3,[data-panel-title]")?.innerText).slice(0, 80) : undefined, words: text ? text.split(" ").length : 0, firstWords: first, tall: Math.round((document.documentElement.scrollHeight / innerHeight) * 10) / 10, heads: [...scope.querySelectorAll("h1,h2,h3")].filter(seen).map((h) => words(h.innerText).slice(0, 70)).slice(0, 25), text: text.slice(0, 2500), controls: list };
};

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width, height: width < 600 ? 844 : 900 } });
const first = await ctx.newPage();
await first.goto(`${base}/login`);
await first.getByLabel("School email").fill(arg("--email", `walk.${role}@example.test`));
await first.getByLabel("Password", { exact: true }).fill(process.env.NAV_PASSWORD ?? "");
await Promise.all([first.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 }), first.locator("form").getByRole("button", { name: "Sign in", exact: true }).click()]);
if (arg("--family")) { // the parent's own pages, seen through "See as parent"
  await first.goto(`${base}/setup/families/${arg("--family")}`);
  await Promise.all([first.waitForURL(/\/parent/, { timeout: 60000 }), first.getByRole("button", { name: /^See as parent/ }).first().click()]);
}
await first.close();

async function settle(page) {
  await page.waitForSelector("h1", { timeout: 30000 }).catch(() => {});
  for (let i = 0, same = 0, last = -1; i < 50 && same < 2; i++) {
    await page.waitForTimeout(120);
    const n = await page.evaluate(() => (document.querySelector('[aria-busy="true"], .animate-pulse') ? -2 : document.body.innerHTML.length)).catch(() => -3);
    same = n >= 0 && n === last ? same + 1 : 0;
    last = n;
  }
}
const places = {};
const queue = [{ place: placeOf(home), url: home }];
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
