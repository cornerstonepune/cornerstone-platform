// The fee register as an Excel file (`?from=2026-04&month=2026-12`, ADR 0303). Owners only: the page's gates, then the database's own.
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { mayFinance } from "../../data";
import { aMonth } from "../../words";
import { register } from "../data";
import { registerWorkbook } from "../workbook";

export async function GET(req: Request): Promise<Response> {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return new Response("Not yours to open.", { status: 403 });
  const q = new URL(req.url).searchParams;
  const month = aMonth(q.get("month") ?? undefined);
  const from = aMonth(q.get("from") ?? undefined) ?? month;
  if (!month || !from || from > month) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(registerWorkbook(await register(from, month, true))), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Fee-register-${from === month ? month : `${from}-to-${month}`}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
