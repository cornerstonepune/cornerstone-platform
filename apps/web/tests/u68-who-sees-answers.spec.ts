/**
 * Who sees a child's answers and papers (goals/own_who_sees_answers.yaml). Nimish, 27 Oct 2026: "The skill and the curriculum
 * is something at a subject level that is open to all teachers ... but their assessments, answers to be checked etc. should be
 * restricted to their grade. Right now 147 answers to check comes to everyone. But Achal should only see the papers he has
 * uploaded." The rule is `staff_sees` (migration 20261222090000); this walks it as two educators and the coordinator.
 *
 * Two classes of the test's own. Achal teaches U67-A and put in two papers: one of his class, one of U67-N's. Neha teaches
 * U67-N; a third paper of her class was put in by nobody known. Each paper has one answer waiting for a person.
 */
import { createHmac } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { menu as theMenu } from "./menu";
import postgres from "postgres";
import { aClass, aPerson, aReadPaper, forgetPerson } from "./rows";
import { paperScreenOf } from "../lib/queries-assessment-extras";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const A = "U67-A";
const N = "U67-N";
const FILE = "u67-achal-upload.pdf";
const ACHAL = { email: "u67-achal@cornerstone.test", name: "U67 Achal", role: "educator", classes: [A] };
const NEHA = { email: "u67-neha@cornerstone.test", name: "U67 Neha", role: "educator", classes: [N] };
const NOT_YOURS = "This paper belongs to another class";
/** The paper screen of a paper of another class is not found for her, said in words, and names nothing of it. (The status
 *  is 200, not 404: the loading screen streams first (app/(app)/loading.tsx) and Next cannot change a status once sent.) */
const refused = async (page: Page, url: string, A_: string) => {
  await page.goto(url);
  await expect(page.getByText("This page could not be found."), url).toBeVisible();
  await expect(page.getByRole("heading", { name: "Check the answers" }), url).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(A_);
};
/** The paper screen opens on the paper itself: its own heading, and no refusal. */
const opens = async (page: Page, url: string) => {
  await page.goto(url);
  await expect(page.getByRole("heading", { name: "Check the answers" }), url).toBeVisible();
  await expect(page.getByText("This page could not be found."), url).toHaveCount(0);
};
type Paper = { sheet: string; capture: string; results: string[]; child: string; screen: string };
let mine: Paper; // Achal's class, put in by Achal
let crossed: Paper; // Neha's class, put in by Achal
let hers: Paper; // Neha's class, put in by nobody known
let run: string;

test.beforeAll(async () => {
  const a = await aClass(sql, A, "G2", ["Asha"]);
  const n = await aClass(sql, N, "G2", ["Neel", "Nita"]);
  const { id: achal } = await aPerson(sql, ACHAL);
  await aPerson(sql, NEHA);
  const [ws] = await sql<{ id: string; item_ids: string[] }[]>`
    select id, item_ids from sheet_template
    where source = 'library' and retired_at is null and skill_set_code = 'ADD.2D2D' and difficulty = 'Medium' order by code limit 1`;
  const paper = async (qr: string, child: string, by: string | null): Promise<Paper> => {
    const p = await aReadPaper(sql, {
      qr,
      child,
      template: ws.id,
      items: ws.item_ids.slice(0, 2),
      reads: [{ status: "correct", read: "1" }, { status: "needs_teacher", read: "7" }],
    });
    await sql`update capture set uploaded_by = ${by}::uuid where id = ${p.capture}`;
    // its paper screen, as the coordinator (who sees every class) is sent to it
    const { href: screen } = (await paperScreenOf({ sheet: p.sheet }, { role: "coordinator", classes: [], subjects: [], id: undefined }))!;
    return { ...p, child, screen };
  };
  mine = await paper("CSU67A01", a.Asha, achal);
  crossed = await paper("CSU67X01", n.Neel, achal);
  hers = await paper("CSU67N01", n.Nita, null);
  // the file Achal put in, as the engine keeps its run (`inbox.read`): the two copies read from it
  await sql`delete from flow_run where flow = 'read-scan' and result ->> 'file' = ${FILE}`;
  [{ id: run }] = await sql<{ id: string }[]>`
    insert into flow_run (tenant_id, flow, trigger, status, finished_at, uploaded_by, result)
    select id, 'read-scan', ${`upload: ${FILE}`}, 'ok', now(), ${achal}::uuid,
           ${sql.json({ file: FILE, pages: 2, copies: [
             { copy: 1, pages: [1], code: "CSU67A01", child_id: a.Asha, answers: 2, capture_id: mine.capture },
             { copy: 2, pages: [2], code: "CSU67X01", child_id: n.Neel, answers: 2, capture_id: crossed.capture },
           ] })}
    from tenant limit 1 returning id`;
});
test.afterAll(async () => {
  await sql`delete from flow_run where id = ${run}::uuid`;
  for (const person of [ACHAL, NEHA]) await forgetPerson(sql, person.email);
  await sql.end();
});

/** A member of staff signed in, as the site signs one in. */
async function as(browser: Browser, email: string): Promise<Page> {
  const body = `${Buffer.from(email).toString("base64url")}.${Date.now() + 3_600_000}`;
  const mac = createHmac("sha256", process.env.E2E_AUTH_SECRET!).update(body).digest("hex");
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "cs_staff", value: `${body}.${mac}`, domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return context.newPage();
}

async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
}

const number = (t: string | null) => Number((t ?? "").replace(/\D/g, "") || 0);

/** The figures a person is shown, each beside the list it counts. */
async function figures(page: Page) {
  await open(page, "/my-day");
  const menu = (await theMenu(page)).getByRole("link", { name: /^My day/ }).getByTestId("waiting");
  // Today's notes tile (page charter B1, B1b: notes to confirm, or notes unconfirmed past their time) is the menu's one figure; the page
  // streams, so the summary is waited for before its tiles are read. A tile with nothing in it is left out (ADR 0279), as is the tile of a person
  // whose notes cannot be read: no notes tile is no notes to confirm
  await page.locator("[data-panel=summary]").first().waitFor({ state: "attached" });
  const tile = page.locator("[data-stat=notes] .b-stat-n");
  const todo = (await tile.count()) ? number(await tile.first().innerText()) : 0;
  // the badge streams in after the page: wait for it to arrive (when anything waits) before it is read
  if (todo) await expect(menu).toBeVisible();
  const badge = (await menu.count()) ? number(await menu.innerText()) : 0;
  // the answers that wait for a person are the rows whose next step is "check"; asking for those lifts the table's ten-row page (the coordinator's
  // own papers would otherwise sit behind other rows made by earlier specs), and every one of them is a line of it
  await open(page, "/children/assessments?view=table&status=check");
  // "N answers to judge" says how many wait for a person, row by row: the Next step's own words
  const said = await page.locator("tr[data-assessment] [data-assessment-next]").evaluateAll((els) => els.map((e) => e.getAttribute("title") ?? ""));
  const listed = said.reduce((x, t) => x + number(/(\d+) answers? to judge/.exec(t)?.[1] ?? "0"), 0);
  const classes = await page.locator("tr[data-assessment]").evaluateAll((els) => els.map((e) => e.getAttribute("data-assessment")!.split("~")[1]));
  return { badge, todo, listed, classes };
}

test("curriculum, skills and the question bank stay open to an educator of another class", async ({ browser }) => {
  const neha = await as(browser, NEHA.email);
  for (const url of ["/", "/setup/skill-sets/ADD.2D2D", "/library", "/setup/curriculum?approve=1"]) {
    await open(neha, url);
    await expect(neha.getByText(/not one of your classes|belongs to another class/i), url).toHaveCount(0);
  }
  await neha.context().close();
});

test("an educator of another class sees none of the paper, and its link and its sign-off are refused in words", { tag: "@core" }, async ({ browser }) => {
  const neha = await as(browser, NEHA.email);
  // the lists: Assessments, its Reading view, the search
  await open(neha, "/children/assessments?view=table");
  const classes = await neha.locator("tr[data-assessment]").evaluateAll((els) => els.map((e) => e.getAttribute("data-assessment")!.split("~")[1]));
  expect(classes, "only her class's papers wait for her").toEqual([N]);
  await open(neha, "/children/assessments?view=table");
  await expect(neha.locator("main")).not.toContainText(A);
  // the file Achal put in holds a paper of her class: she sees the file, counted by her copy alone
  await open(neha, "/children/assessments?view=reading");
  const line = neha.locator("tr", { hasText: FILE });
  await expect(line.locator('td[data-label="Copies read"]')).toHaveText("1");
  await expect(line.locator('td[data-label="Answers"]')).toHaveText("2");
  // the links: the paper, one of its answers, its scan, its child
  await refused(neha, mine.screen, A);
  await refused(neha, `${mine.screen}?answer=${mine.results[1]}`, A);
  expect((await neha.request.get(`/api/scan/${mine.capture}/1`)).status(), "its scan").toBe(403);
  await open(neha, `/growth/${mine.child}`);
  await expect(neha.getByText("This child's class is not one of your classes")).toBeVisible();
  // the sign-off: her own paper's "Sign off" (one page since ADR 0137: a button, no form), sent with Achal's paper in it, is refused in
  // words and changes nothing
  await sql`update item_result set status = 'wrong' where capture_id = ${hers.capture} and status = 'needs_teacher'`;
  try {
    // what the page says is wrong with itself, once its scripts have taken it over
    const faults: string[] = [];
    neha.on("console", (m) => void (m.type() === "error" && faults.push(m.text())));
    neha.on("pageerror", (e) => void faults.push(String(e)));
    await open(neha, hers.screen);
    await neha.waitForLoadState("networkidle");
    // the page React takes over is the page the server sent, not drawn again (a form inside a paragraph once was: CI, 17 Nov 2026)
    expect(faults, "the sign-off page is taken over as it was sent, not drawn again").toEqual([]);
    // put in as the press is sent (the page names the paper and its answers to the server, and a page can be changed by hand): first
    // Achal's paper in place of hers, then, on her own paper, Achal's answers in place of hers. Each is refused in words; nothing is written.
    const written = async () => ({
      signed: (await sql<{ n: number }[]>`select count(*)::int as n from item_result where capture_id in (${mine.capture}, ${hers.capture}) and state = 'confirmed'`)[0].n,
      said: (await sql<{ n: number }[]>`select count(*)::int as n from read_correction where capture_id in (${mine.capture}, ${hers.capture})`)[0].n,
    });
    const before = await written();
    const tampers: ((body: string) => string)[] = [
      (body) => body.replaceAll(hers.sheet, mine.sheet),
      (body) => hers.results.reduce((b, id, i) => b.replaceAll(id, mine.results[i]), body),
    ];
    for (const tamper of tampers) {
      await open(neha, hers.screen);
      await expect(neha.locator("[data-ready]")).toBeAttached();
      let sent = 0;
      await neha.route("**/*", async (route) => {
        const body = route.request().method() === "POST" ? route.request().postData() : null;
        if (!body?.includes(hers.sheet)) return route.continue();
        sent++;
        await route.continue({ postData: tamper(body) });
      });
      await neha.getByRole("button", { name: /^Sign off/ }).click();
      await expect(neha.getByText(NOT_YOURS)).toBeVisible();
      expect(sent, "the press reached the server, changed").toBeGreaterThan(0);
      expect(await written(), "nothing was signed off, and no word was written").toEqual(before);
      await neha.unroute("**/*");
    }
  } finally {
    await neha.unroute("**/*");
    await sql`update item_result set status = 'needs_teacher' where capture_id = ${hers.capture} and raw_read::jsonb ->> 'child_answer' = '7'`;
  }
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from item_result where capture_id = ${mine.capture} and state = 'confirmed'`;
  expect(n, "nothing of Achal's paper was signed").toBe(0);
  // and the form that was sent named Achal's paper, not her own: her own paper is as it was
  const [{ n: own }] = await sql<{ n: number }[]>`select count(*)::int as n from item_result where capture_id = ${hers.capture} and state = 'confirmed'`;
  expect(own, "her own paper was not what was sent").toBe(0);
  await neha.context().close();
});

test("for each person the counts in the menu, What needs doing and Assessments agree with the lists behind them", async ({ browser, page }) => {
  for (const [who, p, waiting] of [
    ["Achal", await as(browser, ACHAL.email), 2],
    ["Neha", await as(browser, NEHA.email), 2],
    ["the coordinator", page, null],
  ] as const) {
    const f = await figures(p);
    expect(f.badge, `${who}: the menu's figure is Today's notes tile`).toBe(f.todo);
    if (waiting !== null) {
      // an educator's list is one page: every answer the figure counts is a line of it, and no more
      expect(f.listed, `${who}: their own answers, not everyone's`).toBe(waiting);
    } else {
      expect(f.listed, "the coordinator's list counts every class's").toBeGreaterThanOrEqual(3);
    }
  }
});

test("the educator who uploaded a paper of another class sees it, and the coordinator sees both", { tag: "@core" }, async ({ browser, page }) => {
  const achal = await as(browser, ACHAL.email);
  await open(achal, "/children/assessments?view=table");
  const classes = await achal.locator("tr[data-assessment]").evaluateAll((els) => els.map((e) => e.getAttribute("data-assessment")!.split("~")[1]));
  expect(classes.sort(), "his class, and the paper of another class he put in").toEqual([A, N]);
  await opens(achal, crossed.screen); // the paper of another class he put in opens
  // a paper of that class he did not put in: not found, and nothing of it named
  await refused(achal, hers.screen, N);
  await open(achal, "/children/assessments?view=reading");
  await expect(achal.locator("tr", { hasText: FILE }).locator('td[data-label="Copies read"]'), "his file, both its copies").toHaveText("2");
  await achal.context().close();
  for (const p of [mine, crossed, hers]) await opens(page, p.screen);
  for (const section of [A, N]) {
    await open(page, `/children/assessments?view=table&class=${section}`);
    await expect(page.locator("main")).toContainText(section);
  }
});
