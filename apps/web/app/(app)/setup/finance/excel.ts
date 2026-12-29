import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { workbook, type Sheet } from "@/lib/xlsx";
import { mayFinance } from "./data";

/** An Excel file for a founder, made on asking and never kept: the page's gates, then the sheets. */
export async function excelFor(name: string, sheets: () => Promise<Sheet[]>): Promise<Response> {
  await requireStaff();
  if (!(await requireRight("finance")) || !(await mayFinance())) return new Response("Not yours to open.", { status: 403 });
  return new Response(new Uint8Array(workbook(await sheets())), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}.xlsx"`, "Cache-Control": "private, no-store" },
  });
}
