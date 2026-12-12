import { requireStaff } from "@/lib/auth";
import { columnsOf, SPECS } from "@/lib/bulk-kinds";
import { toCsv } from "@/lib/csv";
import { requireRight } from "@/lib/rights";
import { searchItems } from "@/lib/catalogue-data";

/** The catalogue template: its columns and two made-up rows. */
export async function GET(): Promise<Response> {
  if (!(await requireRight("setup"))) return new Response("Not yours to open.", { status: 403 });
  const me = await requireStaff();
  // As the upload page: only a person who may set a category (a coordinator or above).
  const got = await searchItems(me.email, "");
  if (got.ok && !got.value.can.categorise) return new Response("Not yours to open.", { status: 403 });
  const spec = SPECS.catalogue;
  return new Response(toCsv(columnsOf(spec), spec.sample), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="catalogue-template.csv"' } });
}
