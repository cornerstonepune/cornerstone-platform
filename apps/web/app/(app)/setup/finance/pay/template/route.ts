// Everyone on the staff list with their salary now, as the sheet to fill and upload again (ADR 0309).
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { financeSetup } from "../../data";
import { excelFor } from "../../excel";
import { BUSINESSES } from "../../words";
import { PAY_COLS, WORK_CELL } from "../columns";
import { payOf } from "../data";

export async function GET(): Promise<Response> {
  await requireStaff();
  if (!(await requireRight("finance"))) return new Response("Not yours to open.", { status: 403 });
  return excelFor("Salaries", async () => {
    const [{ staff }, setup] = await Promise.all([payOf(null), financeSetup()]);
    return [
      { name: "Salaries", rows: [PAY_COLS.map((c) => c.label), ...staff.map((p) => [p.name, p.monthly, null, p.level ? WORK_CELL[p.level] : null, p.business ? BUSINESSES[p.business].name : null, null, p.entity, null])] },
      { name: "What goes in", rows: [["Column", "Needed", "What goes in it"], ...PAY_COLS.map((c) => [c.label, c.needed ? "Yes" : "No", c.help]), ["The companies", null, setup.entities.map((e) => e.name).join(", ")]] },
    ];
  });
}
