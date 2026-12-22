// One entity's month as an Excel file for Tally (`?month=2027-04&entity=<id>`, ADR 0286). Owners only: the page's gates, then the database's own.
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { mayFinance } from "../../data";
import { aMonth } from "../../words";
import { filesOf } from "../data";
import { tallyWorkbook } from "../workbook";

export async function GET(req: Request): Promise<Response> {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return new Response("Not yours to open.", { status: 403 });
  const q = new URL(req.url).searchParams;
  const month = aMonth(q.get("month") ?? undefined);
  const file = month ? await filesOf(month) : null;
  const entity = file?.entities.find((e) => e.id === q.get("entity"));
  if (!month || !entity) return new Response("Not found", { status: 404 });
  const name = `${entity.closed ? "Tally" : "DRAFT-Tally"}-${month}-${entity.name.replace(/[^A-Za-z0-9]+/g, "-")}.xlsx`;
  return new Response(new Uint8Array(tallyWorkbook(month, entity)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
