#!/usr/bin/env node
// The navigation rule, checked without a browser (docs/ux/nav/README.md, ADR 0294): each page belongs to one thing and each thing has one home; each everyday job
// has its way written, inside its limit; and nothing a pull request writes is harder than what it found.
//   node docs/ux/nav/check.mjs [--base <commit>]
// It warns; with NAV_BLOCK=1 it fails.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { routesOf } from "./routes.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const read = (f) => JSON.parse(readFileSync(path.join(here, f), "utf8"));
const at = process.argv.indexOf("--base");
const was = (f) => {
  if (at < 0) return null;
  try { return JSON.parse(execFileSync("git", ["show", `${process.argv[at + 1]}:docs/ux/nav/${f}`], { cwd: root, encoding: "utf8", maxBuffer: 1e8, stdio: ["ignore", "pipe", "ignore"] })); } catch { return null; } // before the file was there
};
const said = [];
const say = (file, title, text) => said.push({ file: `docs/ux/nav/${file}`, title, text });

const things = read("pages.json");
const routes = new Set(routesOf(path.join(root, "apps/web/app")));
const listed = new Map();
for (const [thing, { home, more }] of Object.entries(things))
  for (const r of [home, ...Object.keys(more)]) {
    if (listed.has(r)) say("pages.json", "A page in two places", `${r} is listed under both ${listed.get(r)} and ${thing}: a page is about one thing.`);
    listed.set(r, thing);
    if (!routes.has(r)) say("pages.json", "A page that is gone", `${r} (${thing}) is listed and no such page exists: take it off the list.`);
  }
for (const r of routes)
  if (!listed.has(r)) say("pages.json", "A new page", `${r} is new. Which thing is it about? If that thing is in pages.json, it has a home already: add to that page and delete this one. If the thing is new, list it with its home, and add its everyday jobs to jobs.json.`);

const jobs = read("jobs.json");
const ways = read("ways.json");
const oldWays = was("ways.json");
const oldJobs = was("jobs.json");
for (const j of jobs)
  for (const who of j.who) {
    const way = ways[who]?.[j.id];
    if (!way) { say("ways.json", "A job with no way", `"${j.say}" (${who}) has no way written: write its presses from My day.`); continue; }
    if (way.length > j.max) say("ways.json", "A job over its limit", `"${j.say}" (${who}) takes ${way.length} presses; its limit is ${j.max}.`);
    const old = oldWays?.[who]?.[j.id];
    if (old && way.length > old.length) say("ways.json", "An everyday job got harder", `"${j.say}" (${who}) took ${old.length} presses and now takes ${way.length}.`);
  }
for (const o of oldJobs ?? []) {
  const now = jobs.find((j) => j.id === o.id);
  if (!now) say("jobs.json", "A job taken off the list", `"${o.say}" is no longer checked. A job leaves the list only when the school stops doing it.`);
  else if (now.max > o.max) say("jobs.json", "A limit made looser", `"${o.say}" was allowed ${o.max} presses and is now allowed ${now.max}.`);
}

const block = process.env.NAV_BLOCK === "1";
for (const s of said) console.log(`::${block ? "error" : "warning"} file=${s.file},title=${s.title}::${s.text}`);
console.log(`${routes.size} pages about ${Object.keys(things).length} things, ${jobs.length} everyday jobs: ${said.length ? `${said.length} to put right` : "nothing to put right"}`);
process.exit(block && said.length ? 1 : 0);
