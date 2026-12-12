import { requireStaff } from "@/lib/auth";
import { columnsOf, SPECS } from "@/lib/bulk-kinds";
import { toCsv } from "@/lib/csv";
import { requireRight } from "@/lib/rights";

/** The catalogue template: its columns and two made-up rows. */
export async function GET(): Promise<Response> {
  if (!(await requireRight("setup"))) return new Response("Not yours to open.", { status: 403 });
  await requireStaff();
  const spec = SPECS.catalogue;
  return new Response(toCsv(columnsOf(spec), spec.sample), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="catalogue-template.csv"' } });
}
