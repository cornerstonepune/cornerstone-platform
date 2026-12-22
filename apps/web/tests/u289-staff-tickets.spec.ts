/**
 * U289 — every report from staff is a numbered ticket in one list (ADR 0289). Nimish, 22 Dec 2026: "it's a bug or it's a feature request,
 * right, or a change ... and that gets logged as a ticket ... easier for us to start taking in tickets sequentially."
 */
import { expect, test } from "@playwright/test";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";
import postgres from "postgres";
import { GITHUB_PORT } from "../playwright.config";
import { changeIssue, issuesMade, TEST_TOKEN } from "./github-server";
import { anOwner } from "./owner";
import { aSetting } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const mark = () => `marker${randomBytes(4).toString("hex")}`;
let putBack = async () => {};
test.beforeAll(async () => {
  putBack = await aSetting(sql, "feedback.max_per_hour", 1000);
});
test.afterAll(async () => {
  await putBack();
  await sql.end();
});

/** bin/sync-reports' own script, against this run's database and GitHub. */
const sync = () =>
  promisify(execFile)("node", ["scripts/sync-reports.mts"], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, LIVE: process.env.DATABASE_URL, PRACTICE: "", SITE: "https://console.test", GITHUB_API_URL: `http://127.0.0.1:${GITHUB_PORT}`, GITHUB_FEEDBACK_TOKEN: TEST_TOKEN },
  });

test("a report says what it is first, and the boxes ask for what that kind needs", async ({ page }) => {
  const m = mark();
  await page.goto("/feedback");
  await page.getByRole("radio", { name: "Bug" }).check();
  await expect(page.getByLabel("What went wrong?")).toBeVisible();
  await page.getByRole("radio", { name: "Change" }).check();
  await page.getByLabel("What should change?").fill(`Show the roll number first ${m}`);
  await page.getByLabel("How should it be instead?").fill("Roll number, then name");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("status")).toHaveText(/It is ticket \d+\./);
  const said = Number((await page.getByRole("status").innerText()).match(/ticket (\d+)/)![1]);
  const [note] = await sql<{ kind: string; number: number; site: string }[]>`select kind, number, site from staff_note where happened like ${`%${m}%`}`;
  expect(note).toEqual({ kind: "change", number: said, site: "live" });
  await expect.poll(() => issuesMade().find((i) => i.body.includes(m))?.labels.sort()).toEqual(["change", "from-the-tool"]);
  expect(issuesMade().find((i) => i.body.includes(m))!.body).toContain(`**Ticket:** ${said}`);
});

test("a report with no type is not sent", async ({ page }) => {
  const m = mark();
  await page.goto("/feedback");
  await page.getByLabel("What happened, or what you would like").fill(`No type ${m}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("radio", { name: "Bug" })).toBeFocused();
  expect(await sql`select 1 from staff_note where happened like ${`%${m}%`}`).toHaveLength(0);
});

test("a sent report takes its screenshot with it: the next one, refused, does not bring it back", async ({ page }) => {
  const m = mark();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==", "base64");
  const shot = page.getByRole("img", { name: "The screenshot that will be sent" });
  await page.goto("/feedback");
  await page.getByRole("radio", { name: "Bug" }).check();
  await page.getByLabel("What went wrong?").fill(`Call 98765 43210 ${m}`);
  await page.getByLabel("Screenshot (optional)").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await expect(shot).toBeVisible();
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("status")).toHaveText(/take it out/);
  await expect(shot).toBeVisible(); // refused: it stays, and so does the type
  await expect(page.getByRole("radio", { name: "Bug" })).toBeChecked();
  await page.getByLabel("What went wrong?").fill(`Nothing saved ${m}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("status")).toHaveText(/It is ticket/);
  await expect(shot).toHaveCount(0);
  await page.getByRole("radio", { name: "Change" }).check();
  await page.getByLabel("What should change?").fill("Call 98765 43210");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("status")).toHaveText(/take it out/);
  await expect(shot).toHaveCount(0);
});

test("the list holds every report in ticket order, with its site, and only a founder decides on one", async ({ page }) => {
  const m = mark();
  await sql`
    insert into staff_note (tenant_id, kind, doing, happened, route, role, classes, reporter, site, number)
    select id, k, 'Written on /stock', ${m} || ' ' || k, '/stock', 'educator', 'G2', ${m}, 'practice', nextval('staff_note_number')
    from tenant, unnest(array['feature', 'bug']) with ordinality as x(k, o) where slug = 'cornerstone-pune' order by o`;
  await page.goto("/setup/reports");
  const mine = page.getByRole("row").filter({ hasText: m });
  await expect(mine).toHaveCount(2);
  const numbers = await page.locator("tr[data-ticket]").evaluateAll((all) => all.map((r) => Number((r as HTMLElement).dataset.ticket)).filter(Boolean));
  expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
  await expect(mine.first()).toContainText("practice site");
  await expect(mine.first()).toContainText("an educator of G2");
  // the run's coordinator holds School setup and is no founder: they read the list and cannot decide
  await expect(mine.first().getByRole("button")).toHaveCount(0);
  await page.goto("/setup/reports?kind=feature");
  await expect(mine).toHaveCount(1);
});

test("a founder's word on a ticket moves it and reaches its issue; a closed issue closes its ticket", async ({ page, browser }) => {
  const m = mark();
  await page.goto("/feedback");
  await page.getByRole("radio", { name: "Feature request" }).check();
  await page.getByLabel("What would you like to do that you cannot do now?").fill(`Print a term calendar ${m}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("status")).toHaveText(/It is ticket \d+\./);
  const row = async () => (await sql<{ id: string; status: string; state: string; issue_number: number }[]>`select id, status, state, issue_number from staff_note where happened like ${`%${m}%`}`)[0];
  await expect.poll(async () => (await row()).status).toBe("sent");
  const { id, issue_number } = await row();
  const issue = () => issuesMade().find((i) => i.number === issue_number)!;

  const { context, page: founder } = await anOwner(sql, browser, `U289-${m}`);
  try {
    await founder.goto("/setup/reports");
    const line = founder.getByRole("row").filter({ hasText: m });
    // the buttons are seen without a pointer over the row, and inside the page at 1440
    await expect(line.locator(".act-row")).toHaveCSS("opacity", "1");
    const last = (await line.getByRole("button", { name: /^Not now/ }).boundingBox())!;
    expect(last.x + last.width).toBeLessThanOrEqual(1440);
    await line.getByRole("button", { name: /^Do it/ }).click();
    await expect(line).toHaveAttribute("data-report", "takenUp");
    await sync();
    expect(issue().labels).toContain("scope-locked");
    changeIssue(issue_number, { state: "closed", state_reason: "completed", closed_at: new Date().toISOString() });
    await sync();
    expect((await row()).state).toBe("done");
    // opened again by a founder after it was closed: the later word wins
    await founder.goto("/setup/reports?state=done");
    await founder.getByRole("row").filter({ hasText: m }).getByRole("button", { name: /^Reopen/ }).click();
    await expect.poll(async () => (await row()).state).toBe("takenUp");
    await sync();
    expect(issue().state).toBe("open");
    await sql`update staff_note set state = 'notNow', decided_at = now() where id = ${id}`;
    await sync();
    expect(issue()).toMatchObject({ state: "closed", state_reason: "not_planned" });
    expect(issue().labels).not.toContain("scope-locked");
    // opened again on GitHub after the founder's word: the ticket follows, it is not closed again
    changeIssue(issue_number, { state: "open", state_reason: "reopened", closed_at: null, updated_at: new Date(Date.now() + 1000).toISOString() });
    await sync();
    expect((await row()).state).toBe("received");
    expect(issue().state).toBe("open");
  } finally {
    await context.close();
  }
});
