/**
 * U1397 (#1397, ADR 0211, drawing s2) — Curriculum › Studio › Start a curriculum: subject and grade, the source (a framework already in the
 * school's library, or the school's own objectives), the strands, and the code's estimate for steps 3 to 5 (`GET /studio/start/estimate`);
 * Start (`POST /studio/builds`) makes the curriculum and opens it, its steps 3 to 5 running in the background and stopping at gate 1.
 *
 * The copy's engine has no model key, so the curriculum started here is from the school's own objectives, already written: step 3 has no line
 * to write, step 4 no framework to link to, step 5 (code) orders them into a unit. The framework shown is the spec's own, for maths in a grade
 * of its own (U1397), so nothing here touches the school's rows. Checks what a person is shown or refused, never layout.
 */
import { expect, test, type Browser } from "@playwright/test";
import postgres from "postgres";
import { ENGINE_PORT } from "../playwright.config";
import { aPerson } from "./rows";
import { sessionFor } from "./inventory-fixtures";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const GRADE = "U1397";
import { readFileSync } from "node:fs";
const FW = "U1397-FW";
const STRAND = "Number · U1397 counting";
const HERE = "/setup/curriculum/studio/start";
const LEAD = {
  email: "u1397-lead@cornerstone.test",
  name: "Start Lead",
  role: "curriculum_lead",
  classes: [],
  subjects: [],
};
const OFFICE = {
  email: "u1397-office@cornerstone.test",
  name: "Start Office",
  role: "office",
  classes: [],
  subjects: [],
};
let tenant = "";

async function as(browser: Browser, email: string) {
  const c = await browser.newContext({
    baseURL: "http://localhost:3100",
    deviceScaleFactor: 1,
    viewport: { width: 1440, height: 1000 },
  });
  await c.addCookies([
    {
      name: "cs_staff",
      value: sessionFor(email),
      domain: "localhost",
      path: "/",
      httpOnly: true,
      secure: false,
      sameSite: "Lax",
    },
  ]);
  return { c, page: await c.newPage() };
}

async function forget() {
  await sql`delete from flow_run where flow = 'curriculum.studio' and request ->> 'build' in (select id::text from curriculum_build where grade = ${GRADE})`;
  await sql`delete from curriculum_build where grade = ${GRADE}`;
  await sql`update learning_objective set unit_code = null, unit_ord = null where code like 'U1397-%'`;
  await sql`delete from curriculum_unit where grade = ${GRADE}`;
  await sql`delete from learning_objective where code like 'U1397-%'`;
  await sql`delete from framework_statement where framework_code = ${FW}`;
  await sql`delete from framework where code = ${FW}`;
  await sql`update config set value = value - ${GRADE} where key = 'stmt.band_level'`;
  await sql`update config set value = value - ${FW} where key = 'stmt.scope'`;
  await sql`delete from grade where code = ${GRADE}`;
}

/** What the engine prices Start at for this choice, asked directly: the number the page must show. */
async function priced(params: Record<string, string>): Promise<number> {
  const q = new URLSearchParams({ actor: LEAD.email, ...params });
  const r = await fetch(`http://127.0.0.1:${ENGINE_PORT}/studio/start/estimate?${q}`, { headers: { "X-Engine-Key": process.env.E2E_ENGINE_KEY! } });
  expect(r.status).toBe(200);
  return ((await r.json()) as { estimate: { rupees: number } }).estimate.rupees;
}
const rupees = (n: number) => `₹${Math.ceil(n).toLocaleString("en-IN")}`;

test.beforeAll(async () => {
  [{ id: tenant }] = await sql<{ id: string }[]>`select tenant_id as id from subject where code = 'NUM' limit 1`;
  await forget();
  await sql`insert into grade (tenant_id, code, name, ord) values (${tenant}, ${GRADE}, 'Grade U1397', 997)`;
  await sql`update config set value = value || ${sql.json({ [GRADE]: ["Stage U"] })} where tenant_id = ${tenant} and key = 'stmt.band_level'`;
  await sql`update config set value = value || ${sql.json({ [FW]: { kinds: ["learning_objective"], levels: ["Stage U"], subject: "NUM" } })} where tenant_id = ${tenant} and key = 'stmt.scope'`;
  await sql`insert into framework (tenant_id, code, name, publisher, kind) values (${tenant}, ${FW}, 'U1397 framework', 'Test', 'international')`;
  for (const [code, ord] of [
    ["U1Nc.01", 1],
    ["U1Nc.02", 2],
    ["U2Nc.01", 3],
  ] as const) {
    await sql`insert into framework_statement (tenant_id, framework_code, code, kind, level_code, area, text, ord)
      values (${tenant}, ${FW}, ${code}, 'learning_objective', ${code.startsWith("U1") ? "Stage U" : "Stage V"}, ${STRAND}, 'Counts on in tens', ${ord})`;
  }
  // The school's own objectives for the grade, already written, under one heading.
  for (const n of [1, 2]) {
    await sql`insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal, source, ord)
      values (${tenant}, ${`U1397-LO-${n}`}, ${GRADE}, 'Maths', 'NUM', 'Counting in tens', ${`The child counts on in tens from ${n}0.`}, 'Foundational', 'school', ${n})`;
  }
  await aPerson(sql, LEAD);
  await aPerson(sql, OFFICE);
});

test.afterAll(async () => {
  await forget().catch(() => undefined);
  await sql.end();
});

test("zz probe", async ({ browser }) => {
  const probe = readFileSync(new URL("../../../docs/ux/probe.js", import.meta.url), "utf8");
  const { c, page } = await as(browser, LEAD.email);
  for (const url of [`${HERE}?subject=NUM&grade=${GRADE}&source=framework&framework=${FW}`, "/setup/curriculum/studio"]) {
    await page.goto(url);
    await page.addScriptTag({ content: probe });
    const r = await page.evaluate((u) => (window as unknown as { __uxProbe: (w: Window, r: string) => unknown }).__uxProbe(window, u), url);
    console.log("PROBE", JSON.stringify(r));
    await page.screenshot({ path: `/tmp/zz-${url.includes("start") ? "start" : "home"}.png`, fullPage: true });
  }
  await c.close();
});
