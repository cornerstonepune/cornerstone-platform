/**
 * ADR 0133 — a right answer read in the boxes is marked right whatever its kind's standing, so the Reading view of
 * Assessments must not say that only a trusted kind is settled by the reader alone, beside a table that says otherwise.
 */
import { expect, test } from "@playwright/test";

// Not @core: the browser core is at its budget of 120. The nightly suite runs it.
test("the Reading view says which right answers the reader settles alone", async ({ page }) => {
  await page.goto("/children/assessments?view=reading");
  const panel = page.locator("section[data-card]", { has: page.getByRole("heading", { name: "How the reader is doing" }) });
  await expect(panel.getByText(/an answer read in the boxes of a printed paper as exactly the right number is marked right by the reader alone; any other/)).toBeVisible();
  await expect(panel.getByText(/a kind of question is settled by the reader alone only once/)).toHaveCount(0);
});
