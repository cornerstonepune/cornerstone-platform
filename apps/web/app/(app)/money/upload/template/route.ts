import { requireStaff } from "@/lib/auth";
import { columnsOf, SPECS } from "@/lib/bulk-kinds";
import { toCsv } from "@/lib/csv";
import { requireRight } from "@/lib/rights";

/** The claims template: its columns and two made-up rows. */
export async function GET(): Promise<Response> {
  if (!(await requireRight("money"))) return new Response("Not yours to open.", { status: 403 });
  await requireStaff();
  const spec = SPECS.expenses;
  return new Response(toCsv(columnsOf(spec), spec.sample), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="claims-template.csv"' } });
}
