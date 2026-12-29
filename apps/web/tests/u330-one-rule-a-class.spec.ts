import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// U330: a part's layout is written once. `.b-pair` was written twice for two things, months apart, and the second squeezed the first: the family
// window's instalments were cut beside an empty half (the page check, 30 Dec 2026, number 181).
test("no part of the kit has its layout written twice", () => {
  const css = readFileSync("components/blocks.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const seen = new Map<string, number>();
  let depth: string[] = [];
  // only rules that hold everywhere: one inside @media is a change to the first, not a second
  for (const [, open, close] of css.matchAll(/([^{};]*)\{|(\})/g)) {
    if (close) { depth.pop(); continue; }
    const rule = open.trim();
    if (depth.every((d) => d.startsWith("@layer")) && /^\.b-[\w-]+$/.test(rule)) seen.set(rule, (seen.get(rule) ?? 0) + 1);
    depth = [...depth, rule];
  }
  expect([...seen].filter(([, n]) => n > 1).map(([r]) => r)).toEqual([]);
});
