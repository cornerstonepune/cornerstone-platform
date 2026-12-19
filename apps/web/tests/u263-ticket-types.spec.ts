/**
 * u263 — Ticket types from the parent notes (ADR 0263). Setup › Tickets shows, for each type, who owns it, who is told when
 * it is late, whether the class sees it, and how many sorting words it has:
 *   1 fees belong to the founders and are kept from the class; an injury at school is urgent and the head's; a type with no
 *     owner of its own follows its level
 */
import { expect, test } from "@playwright/test";
import { COORDINATOR, signedIn } from "./desk-rows";

test("1. Setup › Tickets says who owns each type and whether the class sees it @core", async ({ browser }) => {
  const context = await signedIn(browser, COORDINATOR.email);
  const page = await context.newPage();
  await page.goto("/setup/tickets");
  await expect(page.getByRole("heading", { level: 1, name: "Ticket levels and types" })).toBeVisible();
  const types = page.getByRole("table", { name: "Ticket types" });
  for (const h of ["Owner", "Told when late", "Class sees", "Sorting words"]) await expect(types.getByRole("columnheader", { name: h })).toBeVisible();
  const fees = types.getByRole("row").filter({ hasText: "Fees and payments" });
  await expect(fees).toContainText("Co-founder");
  await expect(fees).toContainText("No");
  const injury = types.getByRole("row").filter({ hasText: "Injury at school" });
  await expect(injury).toContainText("Urgent");
  await expect(injury).toContainText("Head");
  await expect(injury).toContainText("Yes");
  const pickup = types.getByRole("row").filter({ hasText: "Late, early or changed pickup" });
  await expect(pickup).toContainText("As its level");
  await context.close();
});
