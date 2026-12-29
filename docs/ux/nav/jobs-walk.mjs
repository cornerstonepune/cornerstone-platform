#!/usr/bin/env node
// The everyday jobs, walked (docs/ux/nav/README.md): signs in as one role and does each job of jobs.json the way ways.json says it is done, press by press from
// My day. A job whose way is gone, or whose last page no longer offers the thing, is named with the press that failed. bin/ci-walk runs it on every pull request.
// For a local or CI copy only: it presses buttons, never one that submits a form. From apps/web:
//   NAV_PASSWORD=… node ../../docs/ux/nav/jobs-walk.mjs --base http://localhost:3100 --role educator --email walk.educator@example.test [--only fee-record]
// A step with `type` types that name in the field it presses (the search box in the bar finds any child from any page).
// It warns; with NAV_BLOCK=1 it fails (ADR 0294). It wants the made-up school (deploy/staging/seed_demo.py), where a paper, a late fee and a question always wait.
import { readFileSync } from "node:fs";
import path from "node:path";
import { READ, chromium, placer, routesOf, settle, signIn } from "./lib.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const base = arg("--base", "http://localhost:3100").replace(/\/$/, "");
const role = arg("--role", "founder");
const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const jobs = read("jobs.json").filter((j) => j.who.includes(role) && (!arg("--only") || arg("--only").split(",").includes(j.id)));
const ways = read("ways.json")[role] ?? {};
const home = "/my-day";
const placeOf = placer(routesOf(path.resolve(process.cwd(), "app")), base, home);
const plain = (s) => s.replace(/[\d,]+/g, "#").replace(/ · # .*$/, "").trim(); // a count in a name is the school's, not the button's
const FRAME = ["menu", "bar"];

/** The presses on this page that lead to the next step: a link by where it goes, anything else by its name. */
const doors = (at, step) => at.controls.filter((c) => !c.off && (c.href ? step.to.includes("> ") ? false : placeOf(c.href) === step.to : c.kind !== "submit" && (plain(c.name) === plain(step.press) || (/: account$/.test(step.press) && /: account$/.test(c.name)))));
/** Whether the job can be done here: one of its `done` lines names this place and, where it asks for one, a button on it. */
const isDone = (job, place, at) => job.done.some(([where, what]) => new RegExp(where).test(place) && (!what || at.controls.some((c) => new RegExp(what).test(c.name) && c.name !== job.not && !FRAME.includes(c.region))));

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const first = await ctx.newPage();
await signIn(first, base, arg("--email", `walk.${role}@example.test`));
await first.close();

// "Say how a lesson went" has nothing to press before the day's first lesson, or on a day without one (a weekend, or a holiday on the school's calendar: bin/ci-walk asks it)
const now = new Date(Date.now() + 5.5 * 3600e3);
const taught = now.getUTCDay() % 6 > 0 && now.getUTCHours() >= 10 && process.env.NAV_HOLIDAY !== "t";

async function walk(page, job) {
  const way = ways[job.id];
  if (!way) return `no way is written for it in ways.json`;
  let refusal = "";
  // the last press may be one row of many (a family, a test): the first may be in a state that does not need the job, so up to four are tried
  for (let row = 0; row < 4; row++) {
    await page.goto(base + home, { waitUntil: "domcontentloaded", timeout: 60000 });
    await settle(page);
    let at = await page.evaluate(READ);
    let place = home;
    for (const [n, step] of way.entries()) {
      const all = doors(at, step);
      const found = step.named ? all.filter((c) => c.name.includes(step.named)) : all; // a class that has what the job is about: Playgroup has no skills to open
      const pick = found[n === way.length - 1 || way.slice(n + 1).every((s) => !s.row) ? row : 0];
      if (!pick) return refusal || `press ${n + 1} of ${way.length}: nothing on ${place} leads to ${step.to} (it was "${step.press}")`;
      const was = page.url();
      const door = page.locator(`[data-nav-i="${pick.i}"]`).first();
      await door.click({ timeout: 5000 });
      if (step.type) {
        await door.pressSequentially(step.type);
        await page.getByRole("option").filter({ hasText: step.type }).first().waitFor({ timeout: 8000 }).catch(() => {}); // the box answers as you type
      }
      if (pick.href) await page.waitForFunction((u) => location.href !== u, was, { timeout: 15000 }).catch(() => {});
      else await page.waitForTimeout(200);
      await settle(page);
      at = await page.evaluate(READ);
      place = step.to.includes("> ") || (at.window && page.url() === was) ? step.to : placeOf(page.url()); // some links open their page as a window over this one
      if (/could not load|^Not yours|^Not found/.test(at.title)) return `press ${n + 1} of ${way.length}: "${pick.name}" opens "${at.title}"`;
    }
    if (isDone(job, place, at)) return "";
    refusal = `${place} opens, but what the job needs is not on it (${job.done.map(([w, c]) => c || w).join(" or ")})`;
  }
  return refusal;
}

const queue = jobs.filter((j) => taught || j.id !== "lesson-record");
if (!taught && queue.length < jobs.length) console.log("--  lesson-record     not tried: no lesson has been taught yet today");
const tried = queue.length;
const lost = [];
await Promise.all(Array.from({ length: 3 }, async () => {
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  for (let job; (job = queue.shift()); ) {
    // a press that times out is done once more from the start: a slow runner is not a lost door
    const once = () => walk(page, job).catch((e) => String(e).split("\n")[0].slice(0, 200));
    let why = await once();
    if (/Timeout/.test(why)) why = await once();
    if (why) lost.push([job, why]);
    console.log(`${why ? "NO " : "ok "} ${job.id.padEnd(17)} ${(ways[job.id] ?? []).map((s) => s.press).join(" → ")}${why ? `\n      ${why}` : ""}`);
  }
}));
await b.close();
console.log(`${role}: ${tried - lost.length} of ${tried} everyday jobs done the way they are written`);
const block = process.env.NAV_BLOCK === "1";
for (const [job, why] of lost) console.log(`::${block ? "error" : "warning"} file=docs/ux/nav/ways.json,title=An everyday job got harder (${role})::${job.say} ${why}. Put the door back, or write the new way (no longer than the old one) in docs/ux/nav/ways.json.`);
process.exit(block && lost.length ? 1 : 0);
