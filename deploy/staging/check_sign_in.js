// Every seat of the trial (ADR 0289) signs in on the demo site with STAGING_PASSWORD, as a person does (staging.yml, `passwords`).
const { chromium } = require("playwright-core");

const SEATS = ["demo.founder", "coordinator1", "coordinator2", "coordinator3", "asha.educator", "bina.educator", "chitra.educator"];
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  let bad = 0;
  for (const who of SEATS) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`https://${process.env.SITE}/login`);
    await page.getByLabel("School email").fill(`${who}@example.test`);
    await page.getByLabel("Password", { exact: true }).fill(process.env.STAGING_PASSWORD);
    await page.locator("form").getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login") || u.searchParams.has("error"), { timeout: 30000 }).catch(() => {});
    const at = new URL(page.url());
    const ok = !at.pathname.startsWith("/login");
    if (!ok) bad++;
    console.log(`${ok ? "ok " : "NO "} ${who} → ${at.pathname}${at.search}`);
    await context.close();
  }
  await browser.close();
  if (bad) {
    console.log(`::error::${bad} demo sign-ins are refused`);
    process.exit(1);
  }
})();
