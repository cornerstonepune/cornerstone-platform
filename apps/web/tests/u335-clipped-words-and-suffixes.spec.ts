import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// U335: two small faults the page check of 30 Dec 2026 found on live (217, 219), each held in the one part that makes it.

test("the words beside a count stand a space off it, and only there are they small", () => {
  const tile = readFileSync("components/stat-tile.tsx", "utf8");
  // a count and its words: "91 of 97"; the words alone are the figure itself ("89.4%")
  expect(tile).toContain('n !== undefined && value ? <> <span className="b-stat-v">');
  // :only-child does not see the count beside it, for a count is bare text: a rule built on it made "91of 97"
  const css = readFileSync("components/blocks.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  expect(css).not.toMatch(/\.b-stat-v:only-child/);
});

test("a long step of the path is cut inside its link, so the link keeps the shape that puts every step on one line", () => {
  const link = /<Link [^>]*data-crumb[\s\S]*?>\n/.exec(readFileSync("components/crumbs.tsx", "utf8"))![0];
  expect(link).not.toMatch(/className="[^"]*\b(block|truncate)\b/);
});
