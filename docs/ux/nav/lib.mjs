// What crawl.mjs (the map) and jobs-walk.mjs (the jobs, replayed in CI) share: what a place is, what a person can see on it, and how to sign in.
import path from "node:path";
import { createRequire } from "node:module";

export { routesOf } from "./routes.mjs";

export const { chromium } = createRequire(path.join(process.cwd(), "package.json"))("playwright"); // run from apps/web

// a place is a route and the parts of the query that change what the page is (a tab, a view, an open window), never a filter's value
const FIXED = new Set(["tab", "view", "show", "section", "new", "span"]);
const ONE = new Set(["drawer", "t", "r", "with", "cls", "set", "topic", "preview", "make", "item", "approve", "head"]); // opens one thing: which one does not matter
export function placer(routes, base, home) {
  const res = routes.map((r) => [r, new RegExp("^" + r.replace(/\[[^\]]+\]/g, "[^/]+") + "$")]);
  return function placeOf(href) {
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
      else if (k === "day" && r === home) q.push("day=*"); // another day of My day answers "what do I teach tomorrow?": a place of its own
    }
    return r + (q.length ? "?" + q.sort().join("&") : "");
  };
}

// every control a person can see, with where it sits
export const READ = () => {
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
  for (const el of document.querySelectorAll("[data-nav-i]")) el.removeAttribute("data-nav-i"); // the frame stays from page to page, and so would its old numbers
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

export async function signIn(page, base, email) {
  if (/cornerstoneschool\.in|supabase|vercel/.test(base)) throw new Error("this presses buttons: never on the live site");
  await page.goto(`${base}/login`);
  await page.getByLabel("School email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(process.env.NAV_PASSWORD ?? "");
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 }), page.locator("form").getByRole("button", { name: "Sign in", exact: true }).click()]);
}

export async function settle(page) {
  await page.waitForSelector("h1", { timeout: 30000 }).catch(() => {});
  for (let i = 0, same = 0, last = -1; i < 50 && same < 2; i++) {
    await page.waitForTimeout(120);
    const n = await page.evaluate(() => (document.querySelector('[aria-busy="true"], .animate-pulse') ? -2 : document.body.innerHTML.length)).catch(() => -3);
    same = n >= 0 && n === last ? same + 1 : 0;
    last = n;
  }
}
