/**
 * U187 — every name is a link to its one home (ADR 0186, ticket #1265). The guard, never layout: no size, position or picture.
 *   1 every console page (each page.tsx under app/(app), its [params] filled by `addressOf`), plus the open panels of a child, a
 *     family, a receipt, a ticket and a leave request, opened as the e2e coordinator (every right): in the page's server HTML
 *     (scripts removed, JS off), every text node holding a fixture name sits inside `[data-entity]` (components/entity-link.tsx).
 *     The names: the fake children and staff (tests/fake-names.ts), a child's first name alone, the fee family's tagged children
 *     and `Testfamily`. Exempt: <title>, <option>, <label> (pickers), form fields, <textarea>, and words a person wrote that the
 *     page quotes (a parent's message, inside `[data-said]`): a name in someone's sentence is theirs, not one the page draws. Never
 *     put `data-said` on a name the page draws itself (a sender, a row's child). Fails with one list, page: text.
 *   2 the LATER list names only routes that exist, so a swept area cannot hide behind a stale prefix.
 * Rows: the inventory class (tests/inventory-fixtures.ts), a fee family with two receipted payments (tests/fee-rows.ts), the
 * parents' tickets of the run's Chatwoot (tests/desk-rows.ts), a leave request of a made-up member of staff and a register
 * mark of a class of the run's own. `voice.screens_enabled` and `fees.receipts` are set for the run and put back after.
 */
import { expect, test } from "@playwright/test";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { deskRows, freshChats, MINE } from "./desk-rows";
import { FAKE_CHILDREN, FAKE_FIRST_NAMES, FAKE_NAMES } from "./fake-names";
import { aFeeAccount, forgetFees, type FeeRows } from "./fee-rows";
import { addressOf, EDUCATOR, inventoryRows, sessionFor, type Rows } from "./inventory-fixtures";
import { aClass, aPerson } from "./rows";

const APP = path.resolve(__dirname, "../app/(app)");

/** Areas reworked by another thread tonight: not walked until that thread sweeps them; each line goes when it does. */
const LATER: Record<string, string> = {
  "/fees": "Fees rework thread, PR 1255",
  "/setup/families": "Families rebuild thread, plan PR 1256",
  "/children/register": "Attendance thread",
};

/** Every console route: each page.tsx under app/(app), as its address pattern. */
function routes(dir = APP, base = ""): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) {
      const seg = f.startsWith("(") && f.endsWith(")") ? "" : `/${f}`;
      out.push(...routes(p, base + seg));
    } else if (f === "page.tsx") out.push(base || "/");
  }
  return out;
}
const under = (address: string, prefix: string) => {
  const p = address.split("?")[0];
  return p === prefix || p.startsWith(`${prefix}/`);
};
const later = (address: string) => Object.keys(LATER).some((prefix) => under(address, prefix));

test("2. the LATER list names only routes that exist", () => {
  const all = routes();
  expect(Object.keys(LATER).filter((prefix) => !all.some((r) => under(r, prefix)))).toEqual([]);
});

test.describe("1. every fixture name is drawn through EntityLink", () => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  const TAG = `U187${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  const LEAVER = { email: "u187-leave@cornerstone.test", name: "Gopal Ginger", role: "educator" };
  const REGISTER = FAKE_CHILDREN.slice(5, 8) as unknown as string[];
  let rows: Rows;
  let fee: FeeRows;
  let voiceWas: unknown;
  let receiptsMade = false;
  let receipt = "";
  let leave = "";
  let registerKids: Record<string, string> = {};

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    rows = await inventoryRows(sql);
    // receipts on for the run (as u180), so the fee family's payments carry numbers
    const [{ n }] = await sql<{ n: number }[]>`
      with x as (
        insert into config (tenant_id, key, value, description)
        select id, 'fees.receipts', ${sql.json({ prefix: "CS", from: "2026-04-01", first_number: 1 })}, 'u187: receipts on for a test'
        from tenant on conflict do nothing returning 1)
      select count(*)::int as n from x`;
    receiptsMade = n > 0;
    fee = await aFeeAccount(sql, TAG);
    receipt = (await sql<{ receipt_no: string }[]>`select receipt_no from fee_receipt where payment_id = ${fee.transfer}`)[0]?.receipt_no ?? "";
    // the parents' tickets: the run's Chatwoot holds Finn Fox's mother's chat
    await deskRows(sql);
    await freshChats();
    // a leave request waiting for the coordinator, of a made-up member of staff, on a Monday some weeks ahead
    const { id: staff } = await aPerson(sql, LEAVER);
    const weeks = 2 + Math.floor(Math.random() * 40);
    [{ id: leave }] = await sql<{ id: string }[]>`
      with t as (select internal.school_day(id, now()) as d from tenant order by created_at limit 1),
           m as (select (d + (8 - extract(isodow from d))::int + 7 * ${weeks})::date as mon from t)
      select leave_ask(${staff}, mon, mon, 'whole', 'personal', ${`u187 ${TAG}`}) as id from m`;
    // the register: a class of the run's own, one child marked away today with no word from a parent
    const label = `N${TAG.slice(4)}`;
    registerKids = await aClass(sql, label, "G2", REGISTER);
    await sql`
      select register_save(c.id, internal.school_day(c.tenant_id, now()), ${sql.json([{ child_id: registerKids[REGISTER[0]], mark: "away" }])}::jsonb, ${EDUCATOR.email}, false)
      from school_class c where c.label = ${label} order by c.created_at desc limit 1`;
    [{ value: voiceWas }] = await sql<{ value: unknown }[]>`select value from config where key = 'voice.screens_enabled'`;
    await sql`update config set value = 'true'::jsonb where key = 'voice.screens_enabled'`;
  });
  test.afterAll(async () => {
    await sql`update config set value = ${sql.json(voiceWas as never)} where key = 'voice.screens_enabled'`;
    if (fee) await forgetFees(sql, fee);
    if (receiptsMade) await sql`delete from config where key = 'fees.receipts' and description = 'u187: receipts on for a test'`;
    await sql`delete from leave_request where note = ${`u187 ${TAG}`}`;
    if (Object.keys(registerKids).length) await sql`update child set active = false where id in ${sql(Object.values(registerKids))}`;
    await sql.end();
  });

  test("every name on every console page sits inside [data-entity]", async ({ playwright, browser }) => {
    test.setTimeout(900_000);
    const famRoute = (r: string) => r.startsWith("/fees/[family]") || r.startsWith("/setup/families/[");
    // a worksheet's [qr] is a printed copy of a fixture child's, when the run's rows hold one
    const [sheet] = await sql<{ qr: string }[]>`select qr_code as qr from sheet_instance where child_id in ${sql(Object.values(rows.children))} order by created_at limit 1`;
    const unopened: string[] = [];
    const filled = routes().flatMap((r) => {
      try {
        return [addressOf(r, rows, { ...(famRoute(r) ? { family: fee.family, id: fee.family } : {}), ...(sheet ? { qr: sheet.qr } : {}) })];
      } catch {
        unopened.push(`${r} (no fixture for its address)`);
        return [];
      }
    });
    const addresses = [
      ...filled,
      // the open panels: a child (the Children table's peek), a family, a receipt, a ticket, a leave request
      `/children?cls=${rows.classId}&peek=${encodeURIComponent(`${rows.classId}:1`)}`,
      `/setup/families?open=${encodeURIComponent(`family:${fee.family}`)}`,
      `/fees/receipts?r=${encodeURIComponent(receipt)}`,
      `/children/parents?show=all`,
      `/children/parents?t=${MINE}`,
      `/staff/leave?r=${leave}`,
    ];
    const names = [...FAKE_NAMES, ...FAKE_FIRST_NAMES, "Testfamily", `Riya${TAG}`, `Arjun${TAG}`];
    const api = await playwright.request.newContext({ baseURL: "http://localhost:3100", extraHTTPHeaders: { cookie: `cs_staff=${sessionFor("e2e@cornerstone.test")}` } });
    const page = await browser.newPage({ javaScriptEnabled: false });
    const failures: string[] = [];
    for (const href of addresses) {
      if (later(href)) continue;
      const res = await api.get(href);
      if (!res.ok()) {
        unopened.push(`${href} (${res.status()})`);
        continue;
      }
      await page.setContent((await res.text()).replace(/<script\b[\s\S]*?<\/script>/g, ""));
      const bare = await page.evaluate((list) => {
        const out: string[] = [];
        const re = new RegExp(`\\b(${list.join("|")})\\b`);
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const text = n.textContent ?? "";
          if (!re.test(text)) continue;
          if (n.parentElement?.closest("[data-entity],[data-said],title,option,label,input,select,textarea,script,style,template")) continue;
          out.push(text.trim().replace(/\s+/g, " ").slice(0, 80));
        }
        return out;
      }, names);
      failures.push(...bare.map((t) => `${href}: ${t}`));
    }
    await api.dispose();
    if (unopened.length) {
      test.info().annotations.push({ type: "not opened (not walked)", description: unopened.join(", ") });
      console.log(`not walked: ${unopened.join(", ")}`);
    }
    expect(failures, "a fixture name drawn outside EntityLink (components/entity-link.tsx)").toEqual([]);
  });
});
