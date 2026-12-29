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
