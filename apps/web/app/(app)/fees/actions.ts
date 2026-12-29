"use server";

import { mustHold } from "@/lib/rights";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { forChoice } from "@/lib/fee-services";
import { namesMayShow, school } from "@/lib/queries-coordinator";
import { takenElsewhere } from "./reference";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HERE = "/fees";

/** The office records a payment. Checked here, on the server, first; the database refuses a cash payment with no receipt number, a cheque with no number and an amount of 0 as well. */
export async function recordPayment(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("fees");
  if (!(await namesMayShow())) redirect(HERE);
  const family = String(form.get("family") ?? "");
  const keep = (["q", "status", "year", "page", "grade", "class", "age", "service"] as const).flatMap((k) => (String(form.get(k) ?? "").trim() ? [`${k}=${encodeURIComponent(String(form.get(k)).trim())}`] : []));
  // recorded on the family's own page: the answer, and the receipt to send, are there
  const home = form.get("to") === "family" && UUID.test(family) ? `/setup/families/${family}?tab=fees&` : null;
  const back = (what: string): never => redirect(home ? home + what : `${HERE}?${[UUID.test(family) ? `drawer=${family}` : "drawer=new", ...keep, what].join("&")}`);
  const amount = String(form.get("amount") ?? "").replace(/,/g, "").trim();
  const paidOn = String(form.get("paid_on") ?? "");
  const route = String(form.get("route") ?? "");
  const reference = String(form.get("reference") ?? "").trim();
  const bank = String(form.get("bank") ?? "").trim();
  const forYear = String(form.get("for_year") ?? "");
  if (!UUID.test(family)) back("refused=family");
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) back("refused=amount");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) back("refused=date");
  if (!["transfer", "cheque", "cash"].includes(route)) back("refused=route");
  if (route === "cheque" && !reference) back("refused=cheque");
  if (route === "cash" && !reference) back("refused=cash");
  if (route === "transfer" && !reference) back("refused=transfer");
  // one bank reference is one transfer: on a second family only when the office says it paid both (ADR 0304)
  if (route === "transfer" && !form.get("shared") && (await takenElsewhere([{ family, reference }])).length) back("refused=twin");
  let planId: string | null = null;
  const { covers, year } = forChoice(forYear); // what the money is for (ADR 0296)
  if (year) {
    const [p] = await sql<{ id: string }[]>`select id::text from fee_plan where year_label = ${year} and tenant_id = ${school()}`;
    if (!p) back("refused=year");
    planId = p.id;
  }
  let id: string;
  try {
    // money for more than one thing is a payment, and a receipt, for each: the database shares it out
    const [r] = await sql<{ id: string | null }[]>`
      select fee_payment_add(${school()}, ${family}, ${amount}, ${paidOn}, ${route}, ${reference || null}, ${bank || null}, null, ${me.email}, ${planId}, ${covers})::text as id`;
    if (!r?.id) return back("refused=family");
    id = r.id;
  } catch {
    return back("refused=other");
  }
  revalidatePath(HERE);
  back(`done=${id}`);
}
