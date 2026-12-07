import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { COLUMNS } from "../rows";

/** The one-row example file for the bulk payment upload. Office only: anyone else gets a 404. */
export async function GET(): Promise<Response> {
  await requireStaff();
  if (!(await namesMayShow())) return new Response("Not found", { status: 404 });
  const body = `${COLUMNS.join(",")}\nSharma,"25,000",15-01-2027,,transfer,UTR123456,HDFC Bank\n`;
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="payments-template.csv"' } });
}
