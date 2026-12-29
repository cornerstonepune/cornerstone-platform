// The profit and loss and the balance sheet as one Excel file (`?month=2027-01&span=quarter`, ADR 0311). Owners only: the page's gates, then the database's own.
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import type { Cell } from "@/lib/xlsx";
import { excelFor } from "../../excel";
import { BUSINESSES, MONTH, aMonth, monthsOf, type Business } from "../../words";
import { levels, linesOf, type Row } from "../levels";
import { sheetOf, sheetRows } from "../sheet-data";

const table = (first: string, cols: { id: string; name: string }[], rows: Row[]): Cell[][] => [[first, ...cols.map((c) => c.name)], ...rows.map((r): Cell[] => [r.what, ...cols.map((c) => r.by[c.id] ?? 0)])];

export async function GET(req: Request): Promise<Response> {
  await requireStaff();
  if (!(await requireRight("finance"))) return new Response("Not yours to open.", { status: 403 });
  const q = new URL(req.url).searchParams;
  const month = aMonth(q.get("month") ?? undefined);
  if (!month) return new Response("Not found", { status: 404 });
  const [from, to] = monthsOf(month, q.get("span") ?? undefined);
  const when = from === to ? MONTH(from) : `${MONTH(from)} to ${MONTH(to)}`;
  return excelFor(`Accounts-${from === to ? from : `${from}-to-${to}`}`, async () => {
    const [lines, g] = [await linesOf(month, q.get("span") ?? undefined, null), await sheetOf(to)];
    const { rows, kept } = levels(lines);
    const cols = [...(Object.keys(BUSINESSES) as Business[]).filter((b) => lines.some((l) => l.business === b)).map((b) => ({ id: b as string, name: BUSINESSES[b].name as string })), { id: "all", name: "Total" }];
    const companies = [...g.entities.filter((e) => g.lines.some((l) => l.entity === e.id)), { id: "all", name: "Together" }];
    return [
      { name: "Profit and loss", rows: [...table(when, cols, rows), ...(kept.length ? [[], ...table("Bought to keep, or to be paid back", cols, kept)] : [])] },
      { name: "Balance sheet", rows: g.lines.length ? table(`On ${g.day}`, companies, sheetRows(g.lines)) : [["No opening balances yet"]] },
    ];
  });
}
