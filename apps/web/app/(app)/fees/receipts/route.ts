import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { requireRight } from "@/lib/rights";
import { onSite } from "@/lib/site-url";
import { familyOf, receiptAt } from "./data";

/** `?r=<receipt number>`: that receipt, on its family's page (ADR 0337: a receipt has no page of its own). Any other address, or a person who may
 *  not open receipts, goes to Fees, which shows or refuses in its own words. */
export async function GET(req: Request) {
  await requireStaff();
  const q = new URL(req.url).searchParams;
  const no = (q.get("r") ?? "").slice(0, 40);
  const family = no && (await requireRight("receipts")) && (await namesMayShow()) ? await familyOf(no) : null;
  return NextResponse.redirect(onSite(family ? receiptAt(family, no, q.get("preview") === "email") : "/fees", req), 307);
}
