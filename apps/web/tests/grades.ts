import { expect, type Page } from "@playwright/test";

/** The grades a page offers and the one that is on: tags up to four, one dropdown past that (ADR 0295), so how many depends on the school's rows. */
export async function gradesOn(page: Page): Promise<{ all: string[]; on: string | null; every: boolean }> {
  const tags = page.getByRole("group", { name: "Grade" });
  const list = page.locator("[data-filterbar] select[name=grade]");
  await expect(tags.or(list)).toBeVisible(); // the page streams: they are read once they are there
  if (await list.count()) {
    const all = await list.locator("option").evaluateAll((es) => es.map((e) => (e as HTMLOptionElement).value));
    return { all: all.filter(Boolean), on: (await list.inputValue()) || null, every: all.includes("") };
  }
  const all = await tags.locator("[data-seg]").evaluateAll((es) => es.map((e) => e.getAttribute("data-seg")!));
  const on = tags.locator("[aria-current=true]");
  return { all, on: (await on.count()) ? await on.getAttribute("data-seg") : null, every: (await tags.getByRole("link", { name: /^Every grade/ }).count()) > 0 };
}
