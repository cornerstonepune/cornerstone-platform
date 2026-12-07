import { step, test } from "./athena-journey";

test("signed in, an educator opens My day", async ({ page }) => {
  // Today became My day (CP-69); /today still redirects there
  await step(page, "/my-day", "My day");
});
