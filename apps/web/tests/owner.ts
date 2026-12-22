/** A signed-in owner, for checks of what only the founders do (ADR 0228: "Agreed fees", changing a fee line).
 *  The owner role alone reaches no class: the open 'owner' grant gives the whole-school reach, as global-setup's coordinator has. */
import { createHmac } from "node:crypto";
import type { Browser } from "@playwright/test";
import type { Sql } from "postgres";
import { aPerson } from "./rows";
import { FAKE_STAFF } from "./fake-names";

export async function anOwner(sql: Sql, browser: Browser, tag: string) {
  const email = `owner-${tag.toLowerCase()}@cornerstone.test`;
  const { id } = await aPerson(sql, { email, name: FAKE_STAFF[6], role: "owner" });
  await sql`
    insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)
    select s.tenant_id, s.id, 'owner', current_date - 1, 'a browser test' from staff s where s.id = ${id}::uuid
    and not exists (select 1 from staff_role_grant g where g.staff_id = s.id and g.role_code = 'owner')`;
  const body = `${Buffer.from(email).toString("base64url")}.${Date.now() + 3_600_000}`;
  const mac = createHmac("sha256", process.env.E2E_AUTH_SECRET!).update(body).digest("hex");
  const context = await browser.newContext({ baseURL: "http://localhost:3100", viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "cs_staff", value: `${body}.${mac}`, domain: "localhost", path: "/", httpOnly: true, secure: false, sameSite: "Lax" }]);
  return { context, page: await context.newPage() };
}
