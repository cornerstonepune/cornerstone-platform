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
  // Chitra's older paper is settled, by a person: left to the reader, whether its right answers still wait for a spot-check depends on how
  // often the reader has matched people on that kind of question across the whole run (22 Dec 2026: 2 waited in one shard)
  await copy(3, "CSB00003", "CSB00003", kids.Chitra, w, ["7", "7", "9"].map((read) => ({ status: "correct", read, checkedBy: "rows.ts" })));
  await copy(4, "CSB00005", "CSB00005", kids.Esha, w, [unsure("7", 1), { status: "correct", read: "7" }, { status: "correct", read: "9" }]);
  // Chitra sat a second paper a week later: her papers are two, each on its own paper screen
  const w3 = await aWorksheet(sql, { code: "U78-C", title: "U78 later", date: "2026-10-28", band: "G1", week: "U78-NEXT", items: sums.map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })) });
  made.CSB00006 = await aReadPaper(sql, {
    qr: "CSB00006", child: kids.Chitra, template: w3.template, items: w3.items, file: scan(path.join(SCANS, "scan-2", "copy01-p1-CSB00006.pdf"), "CSB00006"),
    reads: [{ status: "correct", read: "7" }, unsure("7", 2), { status: "correct", read: "9" }],
  });
  // Devi's copy is settled by a person too, for the same reason as Chitra's (22 Dec 2026: one of its right answers waited for a spot-check
  // in a shard, so the copy had no "Sign it off")
  await copy(1, "CSB00004", "CSB00004", alone.Devi, w2, ["7", "7", "8"].map((read, i) => ({ status: i < 2 ? "correct" : "wrong", read, checkedBy: "rows.ts" })));
  // two more children, one scanned file of their own: Gauri's copy holds Farid's photograph, and every answer on it is settled
  const two = await aClass(sql, "U78-SETTLED", "G1", ["Farid", "Gauri"]);
  const w4 = await sheet("U78-D", "U78-SETTLED");
  // (the last answer wrong, 8 where 6 + 3 is 9: a wrong answer no named mistake explains)
  const done = [0, 1, 2].map((i) => ({ status: i < 2 ? "correct" : "wrong", read: ["7", "7", "8"][i], checkedBy: "rows.ts" }));
  for (const [k, qr, text, child] of [[1, "CSB00007", "CSB00007", two.Farid], [2, "CSB00008", "CSB00007", two.Gauri]] as const)
    made[qr] = await aReadPaper(sql, { qr, child, template: w4.template, items: w4.items, reads: done, file: scan(path.join(SCANS, "scan-3", `copy0${k}-p1-${qr}.pdf`), text) });
  pagesTold(Object.values(made).map((m) => m.capture)); // as a read tells each page: its picture and printed code
  // writing the reader could not make out is `illegible`, as the reader leaves it (rows.ts calls an empty reading blank): so marked again,
  // as every box reading is each time a person checks an answer, it still waits as it did
  await sql`update item_result set raw_read = (raw_read::jsonb || '{"answer_state": "illegible"}'::jsonb)::text
            where status = 'unreadable' and capture_id = any(${Object.values(made).map((m) => m.capture)})`;
});


// One page since ADR 0137 (S22 C1 to C7): what the child wrote is said in the paper's table; whose page a photograph is stands in "More about
// this answer", folded under the table, at the paper's address with that answer named.
type P = import("@playwright/test").Page;
const more = (page: P) => page.getByRole("region", { name: "More about this answer" });
const boxes = (page: P) => page.locator("input[data-fix]");
const SIGN_OFF = /^Sign off/;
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
  await page.goto(await paperAt({ qr: "CSB00005" }));
  // Esha's copy: the answer the reader was unsure of is in focus as the page opens, outlined; her spot-check waits after it
  const one = made.CSB00005.results[0];
  const row = (id: string) => page.locator(`tr[data-q="${id}"]`);
  const waiting = page.locator("tbody:not([hidden]) > tr[data-q]");
  await expect(waiting).toHaveCount(2);
  await expect(row(one)).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("crop-outline")).toBeVisible();
  await expect(page.locator("[data-ready]")).toBeAttached(); // the page's scripts have taken it over, and hear the keys
  await page.keyboard.press("ArrowDown"); // the keyboard goes into the row in focus
  await expect(row(one).locator("input[data-fix]")).toBeFocused();
  await page.keyboard.press("ArrowDown"); // and on to the next answer that waits
  await expect(waiting.nth(1)).toHaveAttribute("aria-current", "true");
  await expect(waiting.nth(1).locator("input[data-fix]")).toBeFocused();
  await expect(row(one)).not.toHaveAttribute("aria-current", "true");
  // nothing opened and nothing loaded: the address is the paper's own
  expect(page.url()).not.toContain("answer=");
});

// "It should be in that same box where we are asking whether it is what the child wrote" (goals/chk_whose_paper.yaml). The Yes button is
// gone (ADR 0137), and so is Reading correct (ADR 0160): the sentence that asks stands under the answer's own row, beside what the system
// read, and the row's Fix reading takes what the child wrote where the system got it wrong.
test("what the child wrote is said in the answer's own row, beside the sentence it answers", async ({ page }) => {
  await page.goto(await paperAt({ qr: "CSB00005" }));
  const id = made.CSB00005.results[0];
  const row = page.locator(`tr[data-q="${id}"]`);
  await expect(page.locator("[data-ready]")).toBeAttached();
  // the sentence is the row's own, directly under it, and the reading it asks about is in that row's box
  const asks = page.locator(`tr[data-q="${id}"] [data-sentence]`);
  await expect(asks).toBeVisible();
  await expect(asks).toContainText("Question 1:");
  await expect(row.locator("[data-system-read]")).toHaveText("7");
  await expect(row.locator("input[data-fix]")).toHaveValue("");
  // no Reading correct, no Blank, never Right or Wrong in that row, and no such button anywhere else on the page
  await expect(row.locator("button[data-accept], button[data-mark-btn]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Reading correct|^Blank for question/ })).toHaveCount(0);
  // a fix typed in the box is said in the person's name, and the row says what the system had read
  await row.locator("input[data-fix]").fill("8");
  await row.locator("input[data-fix]").press("Enter");
  await expect(row).toContainText("You fixed it: the system read 7.");
  expect([...(await sql`select human_read, by from read_correction where item_result_id = ${id}`)]).toEqual([{ human_read: "8", by: "e2e@cornerstone.test" }]);
});

// The lock is the server's, not only a box greyed out in the browser (review of 4 Dec 2026): a request made by hand is refused too.
test("a page that may be another child's is written on by no request: a row's save and the sign-off are refused by the server", async ({ page }) => {
  const [locked, own] = [made.CSB00002, made.CSB00005];
  const written = async () => (await sql`select count(*)::int as n from read_correction where capture_id = ${locked.capture}`)[0].n;
  const before = await written();
  // Bina's copy holds copy 1's photograph: its boxes are disabled. Enabled by hand, a word typed is sent, and refused
  await page.goto(await paperAt({ qr: "CSB00002" }));
  await expect(page.locator("[data-ready]")).toBeAttached();
  const box = page.locator(`tr[data-q="${locked.results[0]}"] input[data-fix]`);
  await expect(box).toBeDisabled();
  await box.evaluate((el: HTMLInputElement) => el.removeAttribute("disabled"));
  await box.fill("7");
  await box.press("Enter");
  await expect(page.locator(`tr[data-q="${locked.results[0]}"]`).getByRole("alert")).toHaveText("Page 1 of this paper may be another child's: say whose page it is before anything is written on it.");
  expect(await written()).toBe(before);
  // the sign-off of Esha's copy as her page sends it, held back, and sent naming Bina's copy and its answers instead
  await page.goto(await paperAt({ qr: "CSB00005" }));
  await expect(page.locator("[data-ready]")).toBeAttached();
  let press: { url: string; headers: Record<string, string>; body: string } | undefined;
  await page.route("**/*", async (route) => {
    const r = route.request();
    if (r.method() !== "POST" || !r.postData()?.includes(own.sheet)) return route.continue();
    press = { url: r.url(), headers: await r.allHeaders(), body: r.postData()! };
    await route.abort();
  });
  await page.getByRole("button", { name: SIGN_OFF }).click();
  await expect.poll(() => press).toBeTruthy();
  await page.unroute("**/*");
  const body = own.results.reduce((b, id, i) => b.replaceAll(id, locked.results[i]), press!.body.replaceAll(own.sheet, locked.sheet));
  const headers = Object.fromEntries(Object.entries(press!.headers).filter(([k]) => !k.startsWith(":") && !["content-length", "host", "cookie", "connection"].includes(k)));
  const res = await page.request.post(press!.url, { headers, data: body });
  expect(await res.text()).toContain("Page 1 of this paper may be another child's");
  expect(await written()).toBe(before);
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from item_result where capture_id = ${locked.capture} and state = 'confirmed'`;
  expect(n).toBe(0);
});

// "cannot be confirmed or signed off until a person chooses" (goals/chk_whose_paper.yaml) holds at every door, not only on the paper's own
// page (third review, 4 Dec 2026): the assessment's "Sign it off", naming a mistake, and the choice itself said of another paper's page.
test("a page that may be another child's is not signed off from the assessment page: refused, saying which paper and page, with the way to choose", async ({ page }) => {
  const doubted = made.CSB00008;
  await page.goto((await paperAt({ qr: "CSB00008" })).replace(/\/[^/]+$/, ""));
  await page.locator("tr", { hasText: "Gauri" }).getByRole("button", { name: "Sign it off" }).click();
  const said = page.getByRole("status").filter({ hasText: "nothing was signed off" });
  await expect(said).toContainText(/Roll 2.s paper: page 1 of it may be another child.s, so nothing was signed off\./);
  await expect(said.getByRole("link", { name: "Say whose page it is" })).toHaveAttribute("href", /\/2\?answer=[0-9a-f-]{36}&more=1/);
  const [{ confirmed, evidence }] = await sql<{ confirmed: number; evidence: number }[]>`
    select count(*) filter (where r.state = 'confirmed')::int as confirmed,
           (select count(*)::int from evidence_event e where e.item_result_id = any(${doubted.results})) as evidence
    from item_result r where r.capture_id = ${doubted.capture}`;
  expect({ confirmed, evidence }).toEqual({ confirmed: 0, evidence: 0 });
});

test("a page that may be another child's takes no named mistake, and another paper's page is not chosen from this one", async ({ page }) => {
  const [doubted, bina] = [made.CSB00008, made.CSB00002];
  const wrong = doubted.results[2];
  // Gauri's wrong answer has no named mistake: naming it, on a page that may not be hers, is refused in words and nothing is kept
  await page.goto(`${await paperAt({ qr: "CSB00008" })}?answer=${wrong}&more=1`);
  const naming = more(page).getByLabel("Name the mistake for question 3");
  await naming.getByRole("button", { name: "None of these" }).first().click();
  await expect(page.getByText(/Nothing was changed: Page 1 of this paper may be another child.s/)).toBeVisible();
  const [kept] = await sql<{ named: unknown; logged: number }[]>`
    select named_mistakes as named, (select count(*)::int from change_log where table_name = 'item_result' and op = 'name_mistake' and row_id = r.id::text) as logged
    from item_result r where r.id = ${wrong}`;
  expect(kept).toEqual({ named: null, logged: 0 });
  // on Bina's paper, "This page is this child's" sent naming Gauri's scan instead: refused, and Gauri's page is as doubted as it was
  await page.goto(`${await paperAt({ qr: "CSB00002" })}?answer=${bina.results[0]}&more=1`);
  await expect(page.locator("[data-ready]")).toBeAttached();
  let sent = 0;
  await page.route("**/*", async (route) => {
    const body = route.request().method() === "POST" ? route.request().postData() : null;
    if (!body?.includes(bina.capture)) return route.continue();
    sent++;
    await route.continue({ postData: body.replaceAll(bina.capture, doubted.capture) });
  });
  await more(page).locator("form:has(input[name=capture_id])").getByRole("button", { name: "This page is this child’s" }).click();
  await expect(page.getByText("Nothing was changed: that page is not a page of this paper")).toBeVisible();
  await page.unroute("**/*");
  expect(sent).toBe(1);
  const chosen = await sql<{ n: number }[]>`select count(*)::int as n from change_log where table_name = 'capture' and op = 'choose_page' and row_id = any(${[doubted.capture, bina.capture]})`;
  expect(chosen[0].n).toBe(0);
});

// The page asks whose page it is of every page of the paper, as the server does: one whose answers are all settled is locked too, with the
// way out on the page (second review, 4 Dec 2026).
test("a page that may be another child's, with nothing waiting on it, still carries the notice and the way to choose", async ({ page }) => {
  await page.goto(await paperAt({ qr: "CSB00008" }));
  await expect(page.locator("[data-ready]")).toBeAttached();
  await expect(page.locator("[data-summary]")).toContainText("nothing waits for the educator");
  // the notice, the button off and saying why, and the link to where a person says whose page it is
  const notice = page.getByRole("alert").filter({ hasText: "may be another child" });
  await expect(notice).toBeVisible();
  const sign = page.getByRole("button", { name: SIGN_OFF });
  await expect(sign).toBeDisabled();
  await expect(page.locator("[data-part=sign-off]")).toContainText(/A page of this paper may be another child.s/);
  await page.locator("[data-part=sign-off]").getByRole("link", { name: "say whose page it is" }).click();
  await expect(page).toHaveURL(/answer=[0-9a-f-]{36}&more=1/);
  const proof = more(page).getByLabel("Whose paper this page is");
  await expect(proof.getByText(/same picture as a page of copy 1 in this file/)).toBeVisible();
  await proof.getByRole("button", { name: "This page is this child’s" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "may be another child" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: SIGN_OFF })).toBeEnabled();
});

test("the same photograph on two children's copies is a plain red notice, and saving waits for a person", async ({ page }) => {
  await openMore(page, "CSB00002");
  const proof = more(page).getByLabel("Whose paper this page is");
  await expect(proof.getByText(/same picture as a page of copy 1 in this file/)).toBeVisible();
  // nothing is written on the page until a person says whose it is: the readings cannot be typed over, and the paper cannot be signed off
  await expect(page.getByRole("alert").filter({ hasText: "may be another child" })).toBeVisible();
  await expect(boxes(page).first()).toBeDisabled();
  await expect(page.getByRole("button", { name: SIGN_OFF })).toBeDisabled();
  await expect(page.locator("[data-ready]")).toBeAttached();
  await proof.getByRole("button", { name: "This page is this child’s" }).click();
  await expect(more(page).getByLabel("Whose paper this page is").getByText("e2e@cornerstone.test said this page is this child’s.")).toBeVisible();
  await expect(boxes(page).first()).toBeEnabled();
  await expect(page.getByRole("alert").filter({ hasText: "may be another child" })).toHaveCount(0);
  // the paper can be signed off again: the answer the reader was unsure of needs no press of its own (ADR 0160)
  await expect(page.getByRole("button", { name: SIGN_OFF })).toBeEnabled();
  await expect(page.locator("[data-part=sign-off]")).toContainText("3 answers: 0 fixed by you, 3 as the system read them");
  // the choice stands on the page's own capture, and is kept as a row of the one history log (CP-27 3C)
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from change_log
    where table_name = 'capture' and row_id = ${made.CSB00002.capture}::text and op = 'choose_page'`;
  expect(n).toBe(1);
});

test("a child's papers are walked from paper to paper, oldest first, and a paper says what it says skill by skill", async ({ page }) => {
  // Chitra's later paper has an answer for a person to judge, so it is the one with a way in
  await openPaper(page, "U78-TEST", "3", "U78-NEXT");
  await expect(page.getByLabel("This child's papers")).toContainText("This child's other papers: 2 in all");
  await expect(page.locator("[data-next-paper]")).toHaveCount(0);
  // by skill: each lane counts the answers settled and what is still with the person; the three signals stay three
  const lane = () => page.getByRole("region", { name: "What this paper says, by skill" }).locator("[data-lane]").first();
  await expect(lane()).toContainText("still with you");
  await page.locator("[data-prev-paper]").click();
  await expect(page.getByLabel("This child's papers")).toContainText("This child's other papers: 2 in all");
  await expect(page.locator("[data-prev-paper]")).toHaveCount(0);
  await expect(lane()).toContainText("3 of 3 right");
  await page.locator("[data-next-paper]").click();
  await expect(page.getByLabel("This child's papers")).toContainText("This child's other papers: 2 in all");
});

test("signing a paper off settles its answers in the person's name, and the copy moves to Results in", async ({ page }) => {
  // Devi's copy, alone in a class of her own: every answer settled, nothing to judge
  await page.goto(`/children/assessments?class=U78-ALONE&view=table`);
  await page.locator("a[data-assessment-row]").first().click();
  const copy = page.locator("tr", { has: page.locator('td[data-label="Child"]', { hasText: /Roll 1$/ }) });
  await copy.getByRole("button", { name: "Sign it off" }).click();
  await expect(page.getByRole("region", { name: /^Results in/ })).toBeVisible();
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from item_result r join capture c on c.id = r.capture_id where c.id = ${made.CSB00004.capture} and r.state = 'confirmed'`;
  expect(n).toBe(3);
});
