import { requireStaff } from "@/lib/auth";
import { columnsOf, SPECS } from "@/lib/bulk-kinds";
import { toCsv } from "@/lib/csv";
import { grades } from "@/lib/queries";
import { requireRight } from "@/lib/rights";
import { mayBulk } from "@/lib/bulk-send";

/** The activities template: its columns and two made-up rows. */
export async function GET(): Promise<Response> {
  if (!(await requireRight("curriculum"))) return new Response("Not yours to open.", { status: 403 });
  const me = await requireStaff();
  // As the upload page: only a coordinator the engine says may upload curriculum.
  if (!(await mayBulk("activities", me.email))) return new Response("Not yours to open.", { status: 403 });
  const spec = SPECS.activities;
  // The made-up rows take a grade the school has, a middle one, so no file names one (test_grades).
  const list = (await grades()).list;
  const grade = list[Math.floor(list.length / 2)]?.code ?? "";
  const sample = spec.sample.map((row) => ({ ...row, grade }));
  return new Response(toCsv(columnsOf(spec), sample), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="activities-template.csv"' } });
}
