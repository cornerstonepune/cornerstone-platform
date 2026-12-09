/**
 * Check answers is quick again (goals/perf-slow-site.yaml, docs/notes/perf-slow-site.md), on the paper screen the queue became (UI-4).
 *
 * Nimish, 2026-10-26: "Once I click what the child has written, it literally takes a few seconds to go to the next one.
 * This wasn't the case previously." — "slow on all clicks". The screen as he saw it: 80 answers waiting over 12 papers,
 * each paper a copy cut from one scan file, two photographed pages each. Each test measures one request the way he
 * makes it and holds it to a budget of time. The timings are this machine's, never live's.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { cpus, loadavg, tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { answerAt } from "./paper-screen";
import { aClass, aReadPaper, aWorksheet, pagesTold } from "./rows";
import { TEST_STAFF } from "./global-setup";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
test.afterAll(async () => sql.end());

// A click took about 8 seconds on 80 answers here before the fix and 0.3 after; CI's machines are slower, so the budget
// is wide of the one and far short of the other.
const BUDGET = 2500;
const SCAN = path.join(tmpdir(), "P6-SCAN");
const KIDS = Array.from({ length: 12 }, (_, i) => `P6 child ${i + 1}`);
const code = (k: number) => `CS${(0xe60000 + k).toString(16).toUpperCase()}`;
const copyFile = (k: number) => path.join(SCAN, `copy${String(k).padStart(2, "0")}-p1-${code(k)}.pdf`);

// Each copy as a phone takes it: two pages, each a 12-megapixel photograph on an A4 page, its code printed in the corner.
const PHOTOS = `
import sys, numpy as np, cv2, pymupdf, segno, io
for f, code in zip(sys.argv[1::2], sys.argv[2::2]):
    doc = pymupdf.open()
    for p in (1, 2):
        rng = np.random.default_rng(abs(hash((code, p))) % 2**32)
        img = np.clip(225 + rng.normal(0, 12, (4032, 3024, 3)), 0, 255).astype(np.uint8)
        buf = io.BytesIO(); segno.make(code, error="h").save(buf, kind="png", scale=18, border=2)
        qr = cv2.imdecode(np.frombuffer(buf.getvalue(), np.uint8), cv2.IMREAD_COLOR)
        img[150:150 + qr.shape[0], 2700 - qr.shape[1]:2700] = qr
        page = doc.new_page(width=595, height=842)
        page.insert_image(page.rect, stream=cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 85])[1].tobytes())
    doc.save(f)
`;

test.beforeAll(async () => {
  test.setTimeout(300_000);
  rmSync(SCAN, { recursive: true, force: true });
  mkdirSync(SCAN, { recursive: true });
  const python = path.resolve(__dirname, "../../../packages/engine/.venv/bin/python");
  execFileSync(python, ["-c", PHOTOS, ...KIDS.flatMap((_, i) => [copyFile(i + 1), code(i + 1)])]);
  const kids = await aClass(sql, "P6-TEST", "G2", KIDS);
  const sums = ["46 + 38", "57 + 28", "68 + 27", "59 + 24", "35 + 47", "26 + 18", "33 + 29", "47 + 45"];
  const w = await aWorksheet(sql, {
    code: "P6-A", title: "P6 paper", date: "2026-10-20", band: "G2", week: "P6-TEST",
    items: sums.map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })),
  });
  // 80 answers to check (8 papers of 7, 4 of 6) and a spot-check each, as the screen showed it
  const told: string[] = [];
  for (const [i, name] of KIDS.entries()) {
    const waiting = i < 8 ? 7 : 6;
    const reads = sums.map((_, n) =>
      n < waiting
        ? { status: "unreadable", why: "not sure of the digits", guess: "84", box: [0.1, 0.2, 0.5, 0.3] }
        : { status: "correct", read: "82" },
    );
    const p = await aReadPaper(sql, { qr: code(i + 1), child: kids[name], template: w.template, items: w.items, reads, file: copyFile(i + 1) });
    await sql`update capture set pages = 2 where id = ${p.capture}`;
    told.push(p.capture);
  }
  pagesTold(told); // each page told as the read tells it, so the screen reads whose paper it is from rows
  await sql`analyze`;
});

/** One request measured, end to end: the time until the next screen shows. A note between two markers in the database's
 *  log lets the statements it cost be counted there (docs/notes/perf-slow-site.md); nothing here depends on them. */
async function measured(what: string, go: () => Promise<unknown>): Promise<number> {
  await sql`select ${`p6 start: ${what}`}::text`;
  const t = Date.now();
  await go();
  const ms = Date.now() - t;
  await sql`select ${`p6 end: ${what}`}::text`;
  console.log(`p6 | ${what} | ${ms} ms`);
  return ms;
}

/** The paper screen of one answer, that answer in view, as the site draws its own link to it. */

const open = (page: Page, url: string) => async () => {
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
};

test("the paper screen opens on a paper of 7 answers waiting within its budget", async ({ page }) => {
  const [r] = await sql<{ id: string }[]>`
    select r.id from item_result r join capture c on c.id = r.capture_id
    where c.path = ${copyFile(1)} and c.superseded_by is null and r.status = 'unreadable' order by r.created_at, r.id limit 1`;
  const url = await answerAt(r.id); // the paper screen, that answer in view
  await open(page, url)(); // the build's first request warms its own code, once
  const screen = page.url().replace(/#.*$/, "");
  const ms = await measured("open the paper screen", open(page, screen));
  // where the time went, so a slow run says whether it was the server, the browser or the machine (the same code has measured
  // 0.4 s and 3.6 s on CI: 12 Nov 2026); the budget below is unchanged
  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    return { firstByte: Math.round(n.responseStart), lastByte: Math.round(n.responseEnd), domReady: Math.round(n.domContentLoadedEventEnd), loaded: Math.round(n.loadEventEnd) };
  });
  console.log(`p6 | where the time went | ${JSON.stringify({ ...nav, cpus: cpus().length, cpu: cpus()[0]?.model, load: loadavg().map((x) => x.toFixed(2)) })}`);
  // the seven the reader was unsure of wait, each saying why (and the paper's one spot-check with them)
  await expect(page.locator("tr[data-q]").filter({ hasText: "Unsure" })).toHaveCount(7);
  expect(ms).toBeLessThan(BUDGET);
});

// One page since ADR 0137: a reading is fixed in its own row (Enter in its Fix reading box, ADR 0160) and nothing loads again; what is held to
// the budget is the same, the time from the person's word to the page showing one answer fewer waiting.
test("one fixed reading goes on to the next answer within its budget", async ({ page }) => {
  // the first answer waiting on the test's own first paper, put back afterwards as it was
  const [r] = await sql<{ id: string; status: string; state: string; misconception_codes: string[]; working_shown: string }[]>`
    select r.id, r.status, r.state, r.misconception_codes, r.working_shown from item_result r join capture c on c.id = r.capture_id
    where c.path = ${copyFile(1)} and c.superseded_by is null and r.status = 'unreadable' order by r.created_at, r.id limit 1`;
  try {
    await page.goto(await answerAt(r.id));
    const standing = page.locator("[data-summary]");
    const n = Number(((await standing.innerText()).match(/(\d+) waits? for the educator/) ?? [])[1]);
    const box = page.locator(`tr[data-q="${r.id}"] input[data-fix]`);
    await expect(page.locator(`tr[data-q="${r.id}"] [data-system-read]`)).toHaveText("84");
    await expect(box).toHaveValue("");
    await expect(page.locator("[data-ready]")).toBeAttached(); // the page's scripts have taken it over: the box answers
    await box.fill("48");
    const ms = await measured("say the child wrote 48", async () => {
      await box.press("Enter");
      await expect(standing).toContainText(new RegExp(`· ${n - 1} waits? for the educator`));
      // and the keyboard is in the next answer's box
      await expect(page.locator(`tr[data-q="${r.id}"] ~ tr[data-q] input[data-fix]`).first()).toBeFocused();
    });
    expect((await sql`select human_read, by from read_correction where item_result_id = ${r.id}`)[0]).toEqual({ human_read: "48", by: TEST_STAFF.email });
    expect(ms).toBeLessThan(BUDGET);
  } finally {
    await sql`delete from read_correction where item_result_id = ${r.id} and by = ${TEST_STAFF.email}`;
    await sql`update item_result set status = ${r.status}, state = ${r.state}, misconception_codes = ${r.misconception_codes},
              working_shown = ${r.working_shown} where id = ${r.id}`;
  }
});

test("the five most-used pages open within their budget", async ({ page }) => {
  for (const [name, url] of [
    ["My day", "/my-day"],
    ["Children", "/setup/classes"],
    ["Assessments", "/children/assessments"],
    ["Results", "/children"],
    ["Skills", "/"],
  ] as const) {
    await open(page, url)();
    expect(await measured(`open ${url} (${name})`, open(page, url)), name).toBeLessThan(BUDGET);
  }
});
