/**
 * u160 — one design system (ADR 0153, docs/frontend/DESIGN.md §0). No browser, no database: the source files, read directly.
 * A screen composes the kit; it never names a token that does not exist, never draws its own table, never sets a colour, size,
 * weight or shadow inline, and never reaches for a Tailwind colour or size. The files that break a rule today are listed here;
 * each list only shrinks (a file is taken off when it is moved onto the kit, never added).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { contrast, readTokens } from "./tokens-file";

const web = path.resolve(__dirname, "..");
const T = readTokens();
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = path.join(d, f);
    return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|css)$/.test(p) ? [p] : [];
  });
const rel = (p: string) => path.relative(web, p).split(path.sep).join("/");
const APP_CSS = walk(path.join(web, "app")).filter((p) => p.endsWith(".css") && !p.endsWith(path.join("app", "globals.css"))).map(rel);
const RAW_CSS = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b(?![\w-])|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/;
const APP = walk(path.join(web, "app")).filter((p) => p.endsWith(".tsx")).map(rel);
const KIT = [...walk(path.join(web, "components")), path.join(web, "app", "globals.css")].map(rel);
const KIT_AND_APP = [...walk(path.join(web, "app")), ...walk(path.join(web, "components"))].map(rel);
const src = (f: string) => readFileSync(path.join(web, f), "utf8");

// Custom properties a part sets for itself at run time (a grid's column count, a bar's share), not tokens.
const RUNTIME = new Set(["--cols", "--h", "--n", "--table-least", "--token", "--lanes", "--share", "--zoom-h", "--table-fit", "--row-tone"]);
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
// A typed length in a class (a width or padding typed in px or rem inside square brackets): pages that held one on 7 Dec 2026. Only shrinks.
const LENGTH_TODAY = new Set([
  "app/(app)/money/claim-queue.tsx",
  "app/(app)/money/page.tsx",
  "app/(app)/money/new/claim-form.tsx",
  "app/(app)/voice/record/recorder.tsx",
  "app/(app)/my-day/my-day-board.tsx",
  "app/(app)/setup/curriculum/to-approve/skill-panel.tsx",
  "app/(app)/setup/catalogue/teach-word.tsx",
  "app/(app)/period/[id]/record.tsx",
  "app/(app)/stock/page.tsx",
  "app/(app)/stock/stock-in-any.tsx",
  "app/(app)/stock/stock-form.tsx",
  "app/(app)/stock/count/count-form.tsx",
]);
// An inline colour or size computed from data (the skill map's fill). Only shrinks.
const INLINE_TODAY = new Set(["app/(app)/growth/[id]/report/skill-map.tsx"]);

test("every var(--…) in the site names a token of tokens.json or a property the part sets itself", { tag: "@core" }, () => {
  const defined = new Set(KIT.flatMap((f) => [...src(f).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1])));
  const unknown: string[] = [];
  for (const f of KIT_AND_APP)
    for (const [, name] of src(f).matchAll(/var\((--[\w-]+)/g))
      if (!(name in T) && !defined.has(name) && !RUNTIME.has(name) && !UNKNOWN_TODAY.has(name)) unknown.push(`${f}: ${name}`);
  expect(unknown, "a token that does not exist: add it to docs/frontend/tokens.json (ADR 0153) or use an existing one").toEqual([]);
});

test("no page draws its own table: DataTable is the one table", { tag: "@core" }, () => {
  const own = APP.filter((f) => /<table[\s>]/.test(src(f)) && !OWN_TABLE_TODAY.has(f));
  expect(own, "use DataTable (components/data-table.tsx)").toEqual([]);
});

test("no page sets a colour, size, weight, radius or shadow inline, or uses a Tailwind colour or size", { tag: "@core" }, () => {
  const INLINE = /style=\{\{[^}]*\b(?:color|background|backgroundColor|fontSize|fontWeight|fontFamily|boxShadow|borderRadius)\s*:\s*(?!["'`]?var\()["'`]?[#\d\w]/;
  const TAILWIND = /\b(?:text|bg|border|shadow|rounded|font)-(?:\[(?!(?:length:|color:)?var)[^\]]+\]|(?:red|green|blue|gray|grey|slate|zinc|neutral|stone|amber|yellow|orange|emerald|teal|sky|indigo|violet|purple|pink|rose|white|black)(?:-\d+)?\b|(?:bold|extrabold|xs|sm|base|lg|xl|2xl|3xl|4xl)\b)/;
  const RAW = /(?<!href=["'`][^"'`]*)#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b(?![\w-])|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(\s*\d/;
  // any utility with a typed length: a px or rem number in square brackets after a utility name; a length is a token (--space-N, --tap, …)
  const LENGTH = /\b[a-z][\w-]*-\[-?\d*\.?\d+(?:px|rem|em)\]/;
  const bad: string[] = [];
  for (const f of APP) {
    const s = src(f).replace(/(^|\s)\/\/.*$/gm, "$1").replace(/\/\*[\s\S]*?\*\//g, "");
    if (INLINE.test(s) && !INLINE_TODAY.has(f)) bad.push(`${f}: an inline style`);
    if (TAILWIND.test(s)) bad.push(`${f}: a Tailwind colour or size`);
    if (RAW.test(s)) bad.push(`${f}: a raw colour`);
    if (LENGTH.test(s) && !LENGTH_TODAY.has(f)) bad.push(`${f}: a typed length in a class`);
  }
  // a page's own style sheet holds no raw colour either
  for (const f of APP_CSS) if (RAW_CSS.test(src(f).replace(/\/\*[\s\S]*?\*\//g, ""))) bad.push(`${f}: a raw colour`);
  expect(bad, "use a token through the kit (docs/frontend/DESIGN.md §0)").toEqual([]);
});
// ADR 0213 (Nimish, 10 Dec 2026: the page has its whole width, so type is larger and easier to read) replaces "the stat's figure is the
// largest type": body and table text 15 px, nothing under 13 px, the page title the largest, a fact's figure smaller than the title.
test("type is large enough to read: body 15 px, nothing under 13 px, the page title the largest", { tag: "@core" }, () => {
  const px = (v: string) => parseFloat(v);
  const sizes = Object.keys(T).filter((k) => k.startsWith("--text-")).map((k) => px(T[k]));
  expect(Math.min(...sizes)).toBe(13);
  expect(px(T["--text-body"])).toBe(15);
  expect(px(T["--text-title-page"])).toBe(Math.max(...sizes));
  expect(px(T["--text-figure"])).toBeLessThan(px(T["--text-title-page"]));
});

test("glass is only for what floats, and the Uptimo accent is the one action", { tag: "@core" }, () => {
  expect(T["--glass"]).toMatch(/rgb\(255 255 255 \/ 0\.78\)/);
  expect(T["--glass-blur"]).toMatch(/^blur\(/);
  expect(T["--action"]).toBe("#25394a"); // loop-allow-color
  expect(T["--ground"]).toBe("#ffffff"); // loop-allow-color
});

test("a school system, never bland: every colour family has its own colours, and every grade has its stage (meanings in tokens.json)", { tag: "@core" }, () => {
  const J = JSON.parse(readFileSync(path.join(web, "design-system/tokens.json"), "utf8"));
  const M = J.meanings;
  const families = ["state", "kind", "subject", "stage"];
  const owner = new Map<string, string>();
  for (const fam of families)
    for (const [member, token] of Object.entries(M[fam].members as Record<string, string>)) {
      const value = T[`--${token}`];
      expect(value, `${fam}.${member}: --${token} is a token`).toBeDefined();
      const was = owner.get(value);
      // a colour means one thing: no value is worn by two members, in one family or across them
      expect(was, `${value} is both ${was} and ${fam}.${member}`).toBeUndefined();
      owner.set(value, `${fam}.${member}`);
    }
  // every grade of the school's vocabulary has a stage, and the stage's chip reads (4.5:1 on its tint)
  const grades = ["PG", "N", "K1", "K2", "G1", "G2", "G3", "G4", "G5", "G6", "G7", "G8", "G9", "G10"];
  for (const g of grades) expect(M.stage.members[M.stage.grades[g]], `grade ${g} has a stage`).toBeDefined();
  for (const st of Object.values(M.stage.members as Record<string, string>))
    expect(contrast(T[`--${st}`], T[`--${st}-bg`]), `${st} on its tint`).toBeGreaterThanOrEqual(4.5);
  // the families too many to colour are carried by an icon and a word, never a colour of their own
  for (const fam of ["service", "ticket", "difficulty"]) expect(M[fam].carrier).not.toMatch(/colour/);
});
