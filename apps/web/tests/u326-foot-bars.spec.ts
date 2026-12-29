import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

// U326: a bar kept at the foot of the window is a `b-stickbar` (components/blocks.css), which stands above a phone's menu. One pinned to
// the bottom by itself sat under the menu with its words and button cut away (the page check, 30 Dec 2026, number 137).
test("no page pins a bar to the foot of the window by itself", () => {
  const files = ["app/(app)", "components"].flatMap((d) => readdirSync(d, { recursive: true }).map((f) => join(d, String(f)))).filter((f) => f.endsWith(".tsx"));
  const under = files.flatMap((f) => readFileSync(f, "utf8").split("\n").flatMap((l, i) => (/\bsticky bottom-0\b/.test(l) ? [`${f}:${i + 1}`] : [])));
  expect(under).toEqual([]);
});
