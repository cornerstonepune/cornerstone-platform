/**
 * How it works (goals/workflows-visible.yaml).
 *
 * Nimish, 2026-09-22: "shows each of the steps as a proper workflow, what is working, and how things are
 * connected." The page draws `workflows.json` — the map the engine's code is held to — so the checks here
 * read that same file and hold the page to it: every step in its workflow, its live number from the
 * database, and the steps each one hands on to.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import postgres from "postgres";

type Step = { code: string; workflow: string; name: string; built: string; takes: string[]; gives: string[]; files: string[] };
const MAP = JSON.parse(readFileSync(path.join(__dirname, "..", "..", "..", "workflows.json"), "utf8")) as {
  workflows: { code: string; name: string }[];
  steps: Step[];
  handovers: { from: string; to: string }[];
};
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

test("every step of the map is drawn in its workflow, with what it is doing now and where it hands on", async ({ page }) => {
  await page.goto("/setup/curriculum/skills");
  // ADR 0187: the footer opens the map over the page as a dialog, the page beneath it unchanged
  await page.locator("[data-frame]").getByRole("link", { name: "How it works" }).first().click();
  const map = page.getByRole("dialog", { name: "How it works" });
  await expect(map).toBeVisible();
  await expect(page).toHaveURL(/\/setup\/curriculum\/skills$/);
  // one table of the steps, the workflow a column of its own (ADR 0213: one list a view, no group rows across a table)
  const table = map.getByRole("region", { name: "The steps" });
  await expect(table).toBeVisible();
  for (const w of MAP.workflows) {
    for (const s of MAP.steps.filter((x) => x.workflow === w.code)) {
      const row = table.locator(`tr[data-step="${s.code}"]`);
      await expect(row, s.code).toBeVisible();
      await expect(row.locator(`[data-workflow="${w.code}"]`)).toContainText(w.name);
      await expect(row).toContainText(s.name);
      await expect(row.getByText(s.built === "live" ? "working" : s.built === "partly" ? "partly built" : "not built yet")).toBeVisible();
      // where this step's output goes: every step that takes something it gives
      for (const next of MAP.steps.filter((x) => x.code !== s.code && x.takes.some((t) => s.gives.includes(t)))) {
        await expect(row.getByRole("link", { name: `${next.code} ${next.name}` }), `${s.code} hands on to ${next.code}`).toBeVisible();
      }
    }
  }
  // its live numbers arrive in the dialog too
  await expect(map.locator('[data-measure="N2"]')).toBeVisible();
  await map.getByRole("button", { name: "Close" }).click();
  await expect(map).toBeHidden();
  await expect(page).toHaveURL(/\/setup\/curriculum\/skills$/);
});

test("the map's page draws the map before its numbers: they never hold it back", async ({ page }) => {
  // ADR 0187: live, the numbers took past the page's 8 s wait and the whole page said "This page could not load"
  const src = readFileSync(path.join(__dirname, "..", "app", "(app)", "setup", "how-it-works", "page.tsx"), "utf8");
  expect(src, "the page does not await the numbers").not.toMatch(/await\s+(deadline\()?\s*(measures|liveMeasures)\(/);
  await page.goto("/setup/how-it-works");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("How it works");
  await expect(page.locator(`tr[data-step="${MAP.steps[0].code}"]`)).toBeVisible();
});

test("the builders' view holds each step's files and commands and every checked connection", async ({ page }) => {
  // the code's words (tables, files, folders) are their own view, one link from the map, so the school's table stays one screen
  await page.goto("/setup/how-it-works");
  await page.locator("[data-builders]").click();
  await expect(page).toHaveURL(/builders=1/);
  for (const s of MAP.steps.filter((x) => x.files.length)) {
    await expect(page.getByRole("article", { name: `${s.code} ${s.name}` }).getByText(`packages/engine/${s.files[0]}`)).toBeVisible();
  }
  for (const h of MAP.handovers) await expect(page.getByText(h.from).first()).toBeVisible();
});

test("a step's number is the database's own, read now", async ({ page }) => {
  // the bank and the library as every page counts them (goals/ux2-one-count-one-thing.yaml)
  const [n] = await sql<{ items: number; worksheets: number }[]>`
    select (select count(*) from item i join skill s on s.tenant_id = i.tenant_id and s.code = i.skill_set_code
             where i.source = 'generated' and i.status = 'active' and s.difficulty ? i.difficulty)::int as items,
           (select count(*) from sheet_template t join skill s on s.tenant_id = t.tenant_id and s.code = t.skill_set_code
             where t.source = 'library' and t.retired_at is null)::int as worksheets`;
  await page.goto("/setup/how-it-works");
  await expect(page.locator('[data-measure="N2"]')).toContainText(n.items.toLocaleString("en-IN"));
  await expect(page.locator('[data-measure="N6"]')).toContainText(n.worksheets.toLocaleString("en-IN"));
  // a step the map says is not built has no number: nothing is invented for it
  for (const s of MAP.steps.filter((x) => x.built === "not built")) await expect(page.locator(`[data-measure="${s.code}"]`)).toHaveCount(0);
});

test("the map fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 860 });
  await page.goto("/setup/how-it-works", { waitUntil: "networkidle" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
