/**
 * u160 — one design system (ADR 0153, docs/frontend/DESIGN.md §0). No browser, no database: the source files, read directly.
 * A screen composes the kit; it never names a token that does not exist, never draws its own table, never sets a colour, size,
 * weight or shadow inline, and never reaches for a Tailwind colour or size. The files that break a rule today are listed here;
 * each list only shrinks (a file is taken off when it is moved onto the kit, never added).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { readTokens } from "./tokens-file";

const web = path.resolve(__dirname, "..");
const T = readTokens();
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = path.join(d, f);
    return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|css)$/.test(p) ? [p] : [];
  });
const rel = (p: string) => path.relative(web, p).split(path.sep).join("/");
const APP = walk(path.join(web, "app")).filter((p) => p.endsWith(".tsx")).map(rel);
const KIT_AND_APP = [...walk(path.join(web, "app")), ...walk(path.join(web, "components"))].map(rel);
const src = (f: string) => readFileSync(path.join(web, f), "utf8");

// Custom properties a part sets for itself at run time (a grid's column count, a bar's share), not tokens.
const RUNTIME = new Set(["--cols", "--h", "--n", "--table-least", "--token", "--lanes", "--share"]);
// Names that are neither a token nor set anywhere: each is a bug to fix in its file. Only shrinks.
const UNKNOWN_TODAY = new Set(["--text-h2", "--surface-2"]);
// Pages that draw their own <table> instead of DataTable. Only shrinks.
const OWN_TABLE_TODAY = new Set([
  "app/(app)/children/assessments/make/parts.tsx",
  "app/(app)/growth/[id]/answers.tsx",
  "app/(app)/library/page.tsx",
  "app/(app)/library/proposals.tsx",
  "app/(app)/skill-sets/[code]/ways.tsx",
  "app/(app)/worksheets/[qr]/library-sheet.tsx",
  "app/(app)/worksheets/[qr]/page.tsx",
  "app/(app)/worksheets/taxonomy/page.tsx",
]);
// An inline colour or size computed from data (the skill map's fill). Only shrinks.
const INLINE_TODAY = new Set(["app/(app)/growth/[id]/report/skill-map.tsx"]);

test("every var(--…) in the site names a token of tokens.json or a property the part sets itself", () => {
  const defined = new Set(KIT_AND_APP.flatMap((f) => [...src(f).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1])));
  const unknown: string[] = [];
  for (const f of KIT_AND_APP)
    for (const [, name] of src(f).matchAll(/var\((--[\w-]+)/g))
      if (!(name in T) && !defined.has(name) && !RUNTIME.has(name) && !UNKNOWN_TODAY.has(name)) unknown.push(`${f}: ${name}`);
  expect(unknown, "a token that does not exist: add it to docs/frontend/tokens.json (ADR 0153) or use an existing one").toEqual([]);
});

test("no page draws its own table: DataTable is the one table", () => {
  const own = APP.filter((f) => /<table[\s>]/.test(src(f)) && !OWN_TABLE_TODAY.has(f));
  expect(own, "use DataTable (components/data-table.tsx)").toEqual([]);
});

test("no page sets a colour, size, weight, radius or shadow inline, or uses a Tailwind colour or size", () => {
  const INLINE = /style=\{\{[^}]*\b(?:color|background|backgroundColor|fontSize|fontWeight|fontFamily|boxShadow|borderRadius)\s*:\s*(?!["'`]?var\()["'`]?[#\d\w]/;
  const TAILWIND = /\b(?:text|bg|border|shadow|rounded|font)-(?:\[(?!(?:length:|color:)?var)[^\]]+\]|(?:red|green|blue|gray|grey|slate|zinc|neutral|stone|amber|yellow|orange|emerald|teal|sky|indigo|violet|purple|pink|rose|white|black)(?:-\d+)?\b|(?:bold|extrabold|xs|sm|base|lg|xl|2xl|3xl|4xl)\b)/;
  const RAW = /(?<!href=["'`][^"'`]*)#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b(?![\w-])|\brgba?\(\s*\d/;
  const bad: string[] = [];
  for (const f of APP) {
    const s = src(f).replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    if (INLINE.test(s) && !INLINE_TODAY.has(f)) bad.push(`${f}: an inline style`);
    if (TAILWIND.test(s)) bad.push(`${f}: a Tailwind colour or size`);
    if (RAW.test(s)) bad.push(`${f}: a raw colour`);
  }
  expect(bad, "use a token through the kit (docs/frontend/DESIGN.md §0)").toEqual([]);
});
test("the summary is compact: a stat's figure is the largest type on a page, and the scale has five sizes", () => {
  const px = (v: string) => parseFloat(v);
  const sizes = new Set(Object.keys(T).filter((k) => k.startsWith("--text-")).map((k) => px(T[k])));
  expect([...sizes].sort((a, b) => a - b)).toEqual([12, 13, 14, 20, 24]);
  expect(px(T["--text-figure"])).toBe(Math.max(...sizes));
});

test("glass is only for what floats, and the Uptimo accent is the one action", () => {
  expect(T["--glass"]).toMatch(/rgb\(255 255 255 \/ 0\.78\)/);
  expect(T["--glass-blur"]).toMatch(/^blur\(/);
  expect(T["--action"]).toBe("#25394a");
  expect(T["--ground"]).toBe("#ffffff");
});
