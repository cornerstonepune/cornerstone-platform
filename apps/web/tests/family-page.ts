import { expect, type Locator, type Page } from "@playwright/test";

/** The family's Message window (ADR 0308), opened on one subject, to one parent when `to` names them: the window itself, to read or press in. */
export async function messageAbout(page: Page, family: string, about: "Fee reminder" | "Daycare booking" | "Onboarding form" | "Sign-in link" | "Something else", to?: string): Promise<Locator> {
  await page.goto(`/setup/families/${family}`);
  await page.getByRole("button", { name: "Message", exact: true }).click();
  const box = page.getByRole("dialog", { name: /^Message the / });
  await expect(box).toBeVisible();
  if (to) await box.getByText(new RegExp(`^${to}`)).click();
  await box.getByText(about, { exact: true }).click();
  return box;
}

const inr = (words: string) => words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** One fee year on the family's own page (ADR 0334), opened. */
export async function feeYear(page: Page, family: string, year = "2027-28") {
  await page.goto(`/setup/families/${family}?year=${year}`);
  const fees = page.getByRole("region", { name: "Fees", exact: true });
  return {
    /** the year's own total: what it comes to, what is paid, what is left */
    comesTo: (amount: string, paid: string, left: string) =>
      expect(fees.getByRole("row").filter({ hasText: "Total" })).toHaveText(new RegExp(`Total\\D*${inr(amount)}\\D*${inr(paid)}\\D*${inr(left)}\\D*$`)),
    /** a child's school fees line by line, in the window their row opens */
    lines: async (/** not needed for a family of one: the table then has no Child column */ child = ""): Promise<Locator> => {
      await fees.getByRole("row").filter({ hasText: "School fees" }).filter({ hasText: child }).getByRole("button", { name: /^(Change|Instalments)$/ }).click();
      const box = page.getByRole("dialog", { name: /^School fees/ });
      await expect(box).toBeVisible();
      return box;
    },
  };
}
/** A line of What happened on the family's page: a payment, a fee changed, a message. */
export const happened = (page: Page, words: string | RegExp) => page.getByRole("region", { name: "What happened" }).getByRole("row").filter({ hasText: words });
/** A card of Open now on the family's page. */
export const openNow = (page: Page, words: string | RegExp) => page.getByRole("region", { name: "Open now" }).getByRole("article").filter({ hasText: words });
/** Record a payment on the family's page: its window, open. */
export async function payHere(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Record a payment" }).first().click();
  const box = page.getByRole("dialog", { name: /^Payment from the / });
  await expect(box).toBeVisible();
  return box;
}
/** "Yes, it has come" on a payment a parent says they made (found by its reference), and its window's one button: the money is recorded. */
export async function recordClaim(page: Page, reference: string) {
  await openNow(page, reference).getByRole("button", { name: "Yes, it has come" }).click();
  await page.getByRole("dialog", { name: /has come$/ }).getByRole("button", { name: "Record the payment" }).click();
}
/** A child's lines on Daycare, clubs, bus (ADR 0338) in a month (YYYY-MM). */
export async function placesIn(page: Page, month: string, child: string): Promise<Locator> {
  await page.goto(`/fees/care?month=${month}&q=${encodeURIComponent(child)}`);
  return page.getByRole("region", { name: "Daycare, clubs, bus", exact: true }).getByRole("row").filter({ hasText: new RegExp(inr(child)) });
}
/** The window of one child's daycare, clubs and bus on the family's page, as that list opens it. */
export async function careWindow(page: Page, family: string, child: string, month: string): Promise<Locator> {
  await page.goto(`/setup/families/${family}?care=${child}&month=${month}`);
  const box = page.getByRole("dialog", { name: /'s (daycare|bus)/ });
  await expect(box).toBeVisible();
  return box;
}
