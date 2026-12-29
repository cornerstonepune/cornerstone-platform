// The expense sheet to fill (ADR 0309): the headings, and on a second sheet every name each of them can take.
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { campuses } from "../../books/data";
import { financeSetup } from "../../data";
import { excelFor } from "../../excel";
import { BUSINESSES } from "../../words";
import { BILL_COLS } from "../columns";
import { billsOf } from "../data";

export async function GET(): Promise<Response> {
  await requireStaff();
  if (!(await requireRight("finance"))) return new Response("Not yours to open.", { status: 403 });
  return excelFor("Expenses-template", async () => {
    const [{ kinds }, setup, places] = await Promise.all([billsOf(null), financeSetup(), campuses()]);
    const lists = [kinds, Object.values(BUSINESSES).map((b) => b.name), places.map((p) => p.name), setup.entities.map((e) => e.name)];
    return [
      { name: "Expenses", rows: [BILL_COLS.map((c) => c.label)] },
      { name: "Names to use", rows: [["What for", "Business", "Campus", "Company"], ...Array.from({ length: Math.max(...lists.map((l) => l.length)) }, (_, i) => lists.map((l) => l[i] ?? null))] },
      { name: "What goes in", rows: [["Column", "Needed", "What goes in it"], ...BILL_COLS.map((c) => [c.label, c.needed ? "Yes" : "No", c.help])] },
    ];
  });
}
