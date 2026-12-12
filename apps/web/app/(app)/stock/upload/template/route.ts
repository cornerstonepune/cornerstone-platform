import { requireStaff } from "@/lib/auth";
import { columnsOf, SPECS } from "@/lib/bulk-kinds";
import { toCsv } from "@/lib/csv";
import { requireRight } from "@/lib/rights";
import { stockCampuses } from "@/lib/stock-access";

/** The stock count template: its columns and two made-up rows. */
export async function GET(): Promise<Response> {
  if (!(await requireRight("stock"))) return new Response("Not yours to open.", { status: 403 });
  const me = await requireStaff();
  // As the upload page: only a person who keeps a store (CP-82); the right alone is not enough.
  if (!(await stockCampuses(me.email))?.length) return new Response("Not yours to open.", { status: 403 });
  const spec = SPECS.stock;
  return new Response(toCsv(columnsOf(spec), spec.sample), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="stock-count-template.csv"' } });
}
