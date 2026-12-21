/**
 * U200 — a child's maths map (ADR 0197 item 4, drawing SO-child-map). Every objective of the child's grade, in teaching order,
 * coloured only by answers whose question kind has a live link to it (`evidence_objective`); answers on unlinked questions are
 * counted once, under the map; one objective over time opens in a dialog from its row.
 *
 * A class of the spec's own (U200-MAP, Grade 2), one child, one library worksheet with two question types (A, B), three of each:
 * A right ×3, B right, wrong, right; signed off. A is linked (live) to a Grade 2 maths objective for the test only.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { FAKE_FIRST_NAMES } from "./fake-names";
import { aClass, aReadPaper, type Read } from "./rows";

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U200-MAP";
const [ANU] = FAKE_FIRST_NAMES;
let child = "";
let SET = "", A = "";

test.beforeAll(async () => {
  const kids = await aClass(sql, SECTION, "G2", [ANU]);
  child = kids[ANU];
  const [ws] = await sql<{ id: string; set: string; a: string; items: string[] }[]>`
    with q as (
      select t.id, t.skill_set_code as set, t.code, i.template, array_agg(i.id order by u.o) as items
      from sheet_template t, unnest(t.item_ids) with ordinality u(id, o) join item i on i.id = u.id
      where t.source = 'library' and t.retired_at is null and t.band = 'G2'
      group by t.id, t.skill_set_code, t.code, i.template having count(*) >= 3)
    select x.id, x.set, x.template as a, x.items[1:3] || y.items[1:3] as items
    from q x join q y on y.id = x.id and y.template > x.template
    order by x.code limit 1`;
  if (!ws) throw new Error("needs a library worksheet of Grade 2 with two question types, three questions each");
  [SET, A] = [ws.set, ws.a];
  const [done] = await sql`select 1 from sheet_instance si join capture c on c.sheet_instance_id = si.id and c.superseded_by is null
                           join item_result r on r.capture_id = c.id and r.state = 'confirmed' where si.qr_code = 'CS200A01' limit 1`;
  if (done) return; // signed off once: evidence is append-only, so a second run reads the first run's paper
  const by = "e2e@cornerstone.test";
  const R: Read = { status: "correct", key: true };
  const reads: Read[] = [R, R, R, R, { status: "wrong", read: "5", checkedBy: by }, R];
  const p = await aReadPaper(sql, { qr: "CS200A01", child, template: ws.id, items: ws.items, reads });
  await sql`select confirm_results(${child}::uuid, ${by}, ${p.capture}::uuid)`;
});
test.afterAll(async () => {
  await sql.end();
});

test("1. no links yet: every objective of the grade is not seen yet, and the answers are counted under the map", async ({ page }) => {
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from learning_objective where band = 'G2' and subject_code = 'NUM' and not retired`;
  await page.goto(`/growth/${child}/map`);
  await expect(page.locator("[data-lo]")).toHaveCount(n);
  await expect(page.locator("[data-testid=unlinked]")).toContainText("6 of");
});

test("2. a live link colours its objective with the child's answers; the dialog shows them by paper", async ({ page }) => {
  const [lo] = await sql<{ tenant: string; code: string; title: string }[]>`
    select tenant_id as tenant, code, title from learning_objective where band = 'G2' and subject_code = 'NUM' and not retired order by code limit 1`;
  const [st] = await sql<{ id: string }[]>`select id from staff where tenant_id = ${lo.tenant} order by id limit 1`;
  const [link] = await sql<{ id: string }[]>`
    insert into question_objective (tenant_id, skill_set_code, template, lo_code, status, made_by, checked_by, signed_by, signed_at)
    values (${lo.tenant}, ${SET}, ${A}, ${lo.code}, 'live', 'u200 linker', 'u200 checker', ${st.id}, now())
    on conflict do nothing returning id`;
  expect(link, "this question kind had no link before the test (a link left behind by another test is a fault, not a skip)").toBeTruthy();
  // what the page threw or logged as an error: a click that opens nothing is often a page that broke while it was drawn
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  try {
    await page.goto(`/growth/${child}/map`);
    const row = page.locator(`[data-lo="${lo.code}"]`);
    await expect(row).toContainText("3"); // its three answers
    await expect(row.locator("[data-block=StatusChip]")).not.toContainText("not seen yet");
    await expect(page.locator("[data-testid=unlinked]")).toContainText("3 of");
    // what the browser asked for after the click, and when: a click whose address never changes says here whether the
    // page's request left, came back, or failed (CI only, 19-21 Dec)
    const t0 = Date.now();
    const asked: string[] = [];
    const at = () => `${Date.now() - t0}ms`;
    page.on("request", (r) => asked.push(`${at()} > ${r.method()} ${r.url().replace(/^https?:\/\/[^/]+/, "")} ${r.headers()["rsc"] ? "rsc" : ""}`));
    page.on("requestfinished", async (r) => asked.push(`${at()} < ${(await r.response())?.status()} ${r.url().replace(/^https?:\/\/[^/]+/, "")}`));
    page.on("requestfailed", (r) => asked.push(`${at()} x ${r.failure()?.errorText} ${r.url().replace(/^https?:\/\/[^/]+/, "")}`));
    await row.getByRole("link", { name: lo.title }).click();
    // the address names the objective first: it can be sent, and a dialog that never opens then says which half broke
    // (with any error the page raised beside the address, and what the browser asked for)
    await expect
      .poll(() => [page.url(), ...errors].join(" | "), { timeout: 15_000 })
      .toMatch(new RegExp(`/growth/${child}/map\\?.*lo=${lo.code}`))
      .catch((e: Error) => {
        throw new Error(`${e.message}\nasked after the click:\n${asked.join("\n")}`);
      });
    test.info().annotations.push({ type: "asked after the click", description: asked.join(" ; ") });
    expect(errors, "errors the map raised").toEqual([]);
    const dialog = page.locator("[data-block=Dialog][open]");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("3 of 3");
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(new RegExp(`/growth/${child}/map$`));
  } finally {
    await sql`delete from question_objective where id = ${link.id}`;
  }
});
