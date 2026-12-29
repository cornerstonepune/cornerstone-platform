/**
 * U332: a file is chosen in one kind of box, the kit's (components/drop-zone.tsx), never the browser's bare "Choose File No file chosen"
 * (page check 54, 150, 164, 168). An input hidden behind a button of the kit is allowed. Reads the code only.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

const ROOT = join(__dirname, "..");
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []));

test("no page draws the browser's own file button", () => {
  const bare = [...files(join(ROOT, "app")), ...files(join(ROOT, "components"))]
    .filter((f) => !f.endsWith("drop-zone.tsx"))
    .flatMap((f) => {
      const s = readFileSync(f, "utf8");
      return [...s.matchAll(/<input\b[\s\S]*?\/>/g)]
        .map((m) => m[0])
        .filter((tag) => /type="file"/.test(tag) && !/\bhidden\b|sr-only|b-vh|opacity-0/.test(tag))
        .map((tag) => `${f.slice(ROOT.length + 1)}: ${tag.slice(0, 80)}`);
    });
  expect(bare, "use FileDrop from components/drop-zone.tsx").toEqual([]);
});
