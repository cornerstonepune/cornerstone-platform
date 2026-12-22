/**
 * U242 — Report a problem from the top bar with what the person expected and a screenshot (ADR 0242). Nimish, 16 Dec 2026: "an educator or
 * anyone else can just take a screenshot of issue, describe their expectation/error and share it with us which should create an issue in
 * github". The picture is kept in the database and opened only by School setup; the issue (a public repository) says where, never the picture.
 */
import { expect, test } from "@playwright/test";
import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { issuesMade } from "./github-server";
import { aSetting } from "./rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
let putBack = async () => {};
test.beforeAll(async () => {
  putBack = await aSetting(sql, "feedback.max_per_hour", 1000);
});
test.afterAll(async () => {
  await putBack();
  await sql.end();
});

// a 2×2 red PNG, made here
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==",
  "base64",
);

test("the top bar's report takes what was expected and a screenshot; the issue says where the picture is, never the picture", async ({ page }) => {
  const m = `marker${randomBytes(4).toString("hex")}`;
  await page.goto("/children");
  await page.locator("[data-bar]").getByRole("link", { name: "Report a problem or suggest something" }).click();
  const dialog = page.getByRole("dialog", { name: "Report a problem or suggest something" });
  await dialog.getByRole("radio", { name: "Bug" }).check();
  await dialog.getByLabel("What went wrong?").fill(`The list did not load ${m}`);
  await dialog.getByLabel("What did you expect to happen?").fill("The class list");
  await dialog.getByLabel("Screenshot (optional)").setInputFiles({ name: "shot.png", mimeType: "image/png", buffer: PNG });
  await expect(dialog.getByRole("img", { name: "The screenshot that will be sent" })).toBeVisible();
  await dialog.getByRole("button", { name: "Send" }).click();
  await expect(dialog.getByRole("status")).toHaveText(/^Thanks, it reached the team\. It is ticket \d+\.$/);

  const [note] = await sql<{ id: string; happened: string }[]>`select id, happened from staff_note where happened like ${`%${m}%`}`;
  expect(note.happened).toBe(`The list did not load ${m}\n\nI expected: The class list`);
  const [shot] = await sql<{ type: string; n: number }[]>`select type, octet_length(bytes) as n from staff_note_shot where note_id = ${note.id}`;
  expect(shot.type).toBe("image/jpeg");
  expect(shot.n).toBeGreaterThan(0);

  await expect.poll(() => issuesMade().filter((i) => i.body.includes(m)).length).toBe(1);
  const issue = issuesMade().find((i) => i.body.includes(m))!;
  expect(issue.body).toContain(`/feedback/shot/${note.id}`);
  expect(issue.body).toContain("I expected: The class list");
  expect(issue.body).not.toMatch(/data:image|base64/);

  // School setup opens the picture; a signed-out request does not
  const res = await page.request.get(`/feedback/shot/${note.id}`);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/jpeg");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  const out = await page.context().browser()!.newContext({ storageState: { cookies: [], origins: [] } });
  const anon = await out.request.get(`/feedback/shot/${note.id}`, { maxRedirects: 0 });
  expect(anon.status()).not.toBe(200);
  await out.close();
});

test("a screenshot that is not a picture is refused in words and nothing is kept", async ({ page }) => {
  const m = `marker${randomBytes(4).toString("hex")}`;
  await page.goto("/feedback");
  await page.getByLabel("What happened, or what you would like").fill(`Odd ${m}`);
  await page.getByLabel("Screenshot (optional)").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(page.getByText("That is not a picture.")).toHaveText("That is not a picture. Please choose a screenshot.");
  await expect(page.getByRole("img", { name: "The screenshot that will be sent" })).toHaveCount(0);
});
