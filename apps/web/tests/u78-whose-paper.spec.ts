/**
 * U78 (UI-4b, PR 3) — whose paper a page is, and walking a paper answer by answer, on the paper screen, with the old assertions
 * (old spec: u78-whose-paper tests 2, 3 and 4; the Yes button is now the save of "what the child wrote", held back the same way).
 *
 * The papers are the test's own (tests/rows.ts): three children of one class cut from one scanned file — copy 1, Bina's copy 2 holding copy 1's very
 * photograph, Chitra's copy 3 — and Esha's, a fourth.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { openPaper, paperAt } from "./paper-screen";
import { aClass, aReadPaper, aWorksheet, pagesTold } from "./rows";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

const SCANS = path.join(tmpdir(), "u78-whose-paper");
const PYTHON = path.resolve(__dirname, "../../../packages/engine/.venv/bin/python");
// A scan: one photograph per page, each the QR of the text given — the same text on two pages is the same photograph.
const scan = (file: string, text: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  execFileSync(PYTHON, ["-I", "-c", `
import io, sys, pymupdf, segno
buf = io.BytesIO(); segno.make(sys.argv[2], error="h").save(buf, kind="png", scale=9, border=4)
doc = pymupdf.open(); page = doc.new_page(); page.insert_image(page.rect, stream=buf.getvalue()); doc.save(sys.argv[1])
`, file, text]);
  return file;
};

type Ids = { sheet: string; capture: string; results: string[] };
const made: Record<string, Ids> = {};

test.beforeAll(async () => {
  const kids = await aClass(sql, "U78-TEST", "G1", ["Mahishmati", "Bina", "Chitra", "Esha"]);
  const alone = await aClass(sql, "U78-ALONE", "G1", ["Devi"]);
  const sums = ["4 + 3", "5 + 2", "6 + 3"];
  const sheet = (code: string, week: string) =>
    aWorksheet(sql, {
      code, title: "U78 paper", date: "2026-10-21", band: "G1", week,
      items: sums.map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })),
    });
  const [w, w2] = [await sheet("U78-A", "U78-TEST"), await sheet("U78-B", "U78-ALONE")];
  // each question its own printed box (`boxes: 1`), or the screen shows the whole page and outlines nothing
  const unsure = (guess: string, n: number) => ({ status: "unreadable", why: "not sure of the digits", guess, box: [0.1, 0.2 * n, 0.5, 0.2 * n + 0.1], boxes: 1 });
  const copy = async (k: number, qr: string, text: string, child: string, t: typeof w, reads: Parameters<typeof aReadPaper>[1]["reads"]) =>
    (made[qr] = await aReadPaper(sql, { qr, child, template: t.template, items: t.items, reads, file: scan(path.join(SCANS, "scan-1", `copy0${k}-p1-${qr}.pdf`), text) }));
  await copy(1, "CSB00001", "CSB00001", kids.Mahishmati, w, [unsure("7", 1), unsure("7", 2), { status: "correct", read: "9" }]);
  await copy(2, "CSB00002", "CSB00001", kids.Bina, w, [unsure("7", 1), { status: "correct", read: "7" }, { status: "correct", read: "9" }]); // copy 1's photograph
  await copy(3, "CSB00003", "CSB00003", kids.Chitra, w, [{ status: "correct", read: "7" }, { status: "correct", read: "7" }, { status: "correct", read: "9" }]);
  await copy(4, "CSB00005", "CSB00005", kids.Esha, w, [unsure("7", 1), { status: "correct", read: "7" }, { status: "correct", read: "9" }]);
  // Chitra sat a second paper a week later: her papers are two, each on its own paper screen
  const w3 = await aWorksheet(sql, { code: "U78-C", title: "U78 later", date: "2026-10-28", band: "G1", week: "U78-NEXT", items: sums.map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })) });
  made.CSB00006 = await aReadPaper(sql, {
    qr: "CSB00006", child: kids.Chitra, template: w3.template, items: w3.items, file: scan(path.join(SCANS, "scan-2", "copy01-p1-CSB00006.pdf"), "CSB00006"),
    reads: [{ status: "correct", read: "7" }, unsure("7", 2), { status: "correct", read: "9" }],
  });
  await copy(1, "CSB00004", "CSB00004", alone.Devi, w2, [{ status: "correct", read: "7" }, { status: "correct", read: "7" }, { status: "wrong", read: "8", checkedBy: "rows.ts" }]);
  pagesTold(Object.values(made).map((m) => m.capture)); // as a read tells each page: its picture and printed code
});


// One page since ADR 0137 (S22 C1 to C7): what the child wrote is said in the paper's table; whose page a photograph is stands in "More about
// this answer", folded under the table, at the paper's address with that answer named.
type P = import("@playwright/test").Page;
const more = (page: P) => page.getByRole("region", { name: "More about this answer" });
const boxes = (page: P) => page.locator("input[data-reading]");
/** A copy's paper screen with more about one of its answers unfolded, as an educator reaches it: the answer's row, then the one quiet link
 *  under the table. */
async function openMore(page: P, qr: string, n = 0) {
  const id = made[qr].results[n];
  await page.goto(await paperAt({ qr }));
  await expect(page.getByRole("heading", { name: "Check the answers" })).toBeVisible();
  await expect(page.locator("[data-ready]")).toBeAttached();
  await page.locator(`tr[data-q="${id}"] td`).first().click();
  await page.getByRole("link", { name: /^A right answer is wrong, or a page is another child/ }).click();
  await expect(page).toHaveURL(new RegExp(`answer=${id}&more=1`));
}

test("beside the picture, the page's own proof: the crop outlined, the printed code, the copy and the page", async ({ page }) => {
  await openMore(page, "CSB00001");
  const proof = more(page).getByLabel("Whose paper this page is");
  await expect(proof.getByText("CSB00001").first()).toBeVisible();
  await expect(proof.getByText("Copy 1 of 4 in this file · page 1 of 1")).toBeVisible();
  await expect(page.getByTestId("crop-outline")).toBeVisible();
  const photo = page.locator("figure[data-block=PageImage] img");
  await expect.poll(() => photo.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  // a copy whose photograph is its own carries no notice
  await openMore(page, "CSB00005");
  await expect(more(page).getByLabel("Whose paper this page is").getByText("same picture")).toHaveCount(0);
  await expect(page.getByText("Copy 4 of 4 in this file · page 1 of 1")).toBeVisible();
});

test("a paper is walked answer by answer with the arrow keys: each row in focus is the one outlined", async ({ page }) => {
  await page.goto(await paperAt({ qr: "CSB00001" }));
  // Mahishmati's copy has two answers the reader was unsure of: the first is in focus as the page opens
  const [one, two] = made.CSB00001.results;
  const row = (id: string) => page.locator(`tr[data-q="${id}"]`);
  await expect(row(one)).toHaveAttribute("aria-current", "true");
  const first = await page.getByTestId("crop-outline").getAttribute("style");
  await expect(page.locator("[data-ready]")).toBeAttached(); // the page's scripts have taken it over, and hear the keys
  await page.keyboard.press("ArrowDown");
  if (await row(one).locator("input[data-reading]").isEnabled()) await page.keyboard.press("ArrowDown"); // the first press takes the keyboard into the row in focus
  await expect(row(two)).toHaveAttribute("aria-current", "true");
  await expect.poll(() => page.getByTestId("crop-outline").getAttribute("style")).not.toBe(first);
  // nothing opened and nothing loaded: the address is the paper's own
  expect(page.url()).not.toContain("answer=");
});

test("the same photograph on two children's copies is a plain red notice, and saving waits for a person", async ({ page }) => {
  await openMore(page, "CSB00002");
  const proof = more(page).getByLabel("Whose paper this page is");
  await expect(proof.getByText(/same picture as a page of copy 1 in this file/)).toBeVisible();
  // nothing is written on the page until a person says whose it is: the readings cannot be typed over, and the paper cannot be signed off
  await expect(page.getByRole("alert").filter({ hasText: "may be another child" })).toBeVisible();
  await expect(boxes(page).first()).toBeDisabled();
  await expect(page.getByRole("button", { name: /^All correct: sign off/ })).toBeDisabled();
  await expect(page.locator("[data-ready]")).toBeAttached();
  await proof.getByRole("button", { name: "This page is this child’s" }).click();
  await expect(more(page).getByLabel("Whose paper this page is").getByText("e2e@cornerstone.test said this page is this child’s.")).toBeVisible();
  await expect(boxes(page).first()).toBeEnabled();
  await expect(page.getByRole("button", { name: /^All correct: sign off/ })).toBeEnabled();
  // the choice stands on the page's own capture, and is kept as a row of the one history log (CP-27 3C)
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from change_log
    where table_name = 'capture' and row_id = ${made.CSB00002.capture}::text and op = 'choose_page'`;
  expect(n).toBe(1);
});

test("a child's papers are walked from paper to paper, oldest first, and a paper says what it says skill by skill", async ({ page }) => {
  // Chitra's later paper has an answer for a person to judge, so it is the one with a way in
  await openPaper(page, "U78-TEST", "3", "U78-NEXT");
  await expect(page.getByLabel("This child's papers")).toContainText("Paper 2 of 2 for this child");
  await expect(page.locator("[data-next-paper]")).toHaveCount(0);
  // by skill: each lane counts the answers settled and what is still with the person; the three signals stay three
  const lane = () => page.getByRole("region", { name: "What this paper says, by skill" }).locator("[data-lane]").first();
  await expect(lane()).toContainText("still with you");
  await page.locator("[data-prev-paper]").click();
  await expect(page.getByLabel("This child's papers")).toContainText("Paper 1 of 2 for this child");
  await expect(page.locator("[data-prev-paper]")).toHaveCount(0);
  await expect(lane()).toContainText("3 of 3 right");
  await page.locator("[data-next-paper]").click();
  await expect(page.getByLabel("This child's papers")).toContainText("Paper 2 of 2 for this child");
});

// The Yes button is gone (ADR 0137: "Yes, the child wrote X" after "You said…" saved the same reading twice): the reader's guess stands in the
// answer's own box, said why beside it, and is accepted there or with the whole paper.
test("the reader's guess stands in the answer's own row, with why it waits and a Blank beside it", async ({ page }) => {
  await page.goto(await paperAt({ qr: "CSB00001" }));
  const row = page.locator(`tr[data-q="${made.CSB00001.results[0]}"]`);
  await expect(row.locator("input[data-reading]")).toHaveValue("7");
  await expect(row.locator("[data-why]")).toHaveText("reader unsure");
  await expect(row.getByRole("button", { name: /^Blank for question/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Yes, the child wrote/ })).toHaveCount(0);
  await expect(row.getByRole("button", { name: /^(Right|Wrong)/ })).toHaveCount(0);
});

test("signing a paper off settles its answers in the person's name, and the copy moves to Results in", async ({ page }) => {
  // Devi's copy, alone in a class of her own: every answer settled, nothing to judge
  await page.goto(`/children/assessments?class=U78-ALONE&view=table`);
  await page.locator("a[data-assessment-row]").first().click();
  const copy = page.locator("tr", { has: page.locator("td", { hasText: /^1$/ }) });
  await copy.getByRole("button", { name: "Sign it off" }).click();
  await expect(page.getByRole("region", { name: /^Results in/ })).toBeVisible();
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from item_result r join capture c on c.id = r.capture_id where c.id = ${made.CSB00004.capture} and r.state = 'confirmed'`;
  expect(n).toBe(3);
});
