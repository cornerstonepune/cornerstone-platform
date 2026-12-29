"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { mustHold } from "@/lib/rights";
import { rs } from "@/lib/money-format";
import { attempt } from "../attempt";
import { businessOf, named } from "../bills/columns";
import { campuses } from "../books/data";
import { financeSetup } from "../data";
import { flat, type Read } from "../sheet";
import { sent } from "../upload-read";
import type { Judged, UploadState } from "../upload-types";
import { BUSINESSES, DAY, MONTH, WORK } from "../words";
import { PAY_COLS, workOf } from "./columns";
import { payOf } from "./data";

type Fields = { row: number; staff: string; from: string; monthly: string; business: string; campus: string; entity: string; work: string; why: string };

/** A salary sheet read, checked or saved (ADR 0309), through the same door as a salary typed by hand. Pay is never logged and the file is never kept. */
export async function uploadSalaries(_prev: UploadState, form: FormData): Promise<UploadState> {
  await requireStaff();
  await mustHold("finance");
  const id = crypto.randomUUID();
  const got = await sent(form, PAY_COLS, ["from", "entity"]);
  if ("refused" in got) return { id, notice: got.refused };
  const from = /^20\d{2}-\d{2}$/.test(got.said.from) ? got.said.from : null;
  if (!from) return { id, notice: "Choose the month the salaries start." };
  const [{ staff, today }, setup, places] = await Promise.all([payOf(from), financeSetup(), campuses()]);
  const people = staff.map((p) => ({ id: p.staff_id, name: p.name }));
  const fields: Fields[] = [];
  const seen = new Set<string>();
  const judge = ({ row, cells: c, bad }: Read): Judged => {
    const found = named(c.name, people) ?? (people.some((p) => p.id === got.picked[c.name]) ? got.picked[c.name] : null);
    const p = staff.find((s) => s.staff_id === found);
    const month = c.from || from;
    const business = c.business ? businessOf(c.business) : (p?.business ?? "school");
    const work = c.work ? workOf(c.work) : (p?.level ?? null);
    const entity = c.entity ? named(c.entity, setup.entities) : (p?.entity_id ?? setup.businesses.find((b) => b.code === business)?.entity_id ?? got.said.entity);
    const campus = c.campus ? named(c.campus, places) : (p?.campus_id ?? "");
    const out: Judged = {
      row, amount: Number(c.monthly) || 0,
      shows: [p?.name ?? c.name, p?.monthly ? `${rs(p.monthly)} now` : "No salary yet", /^\d{4}-\d{2}$/.test(month) ? MONTH(month) : month, [work ? WORK[work].replace(/ \(.*/, "") : c.work, business ? BUSINESSES[business].name : c.business].filter(Boolean).join(" · "), setup.entities.find((e) => e.id === entity)?.name ?? c.entity],
    };
    if (bad) return { ...out, why: `${bad}.` };
    if (!flat(c.name)) return { ...out, why: "It has no name." };
    if (!p) return { ...out, ask: c.name };
    if (seen.has(`${p.staff_id}:${month}`)) return { ...out, why: `${p.name} is in the file twice for ${MONTH(month)}.` };
    seen.add(`${p.staff_id}:${month}`);
    if (!business) return { ...out, why: `“${c.business}” is not School, Daycare, Clubs, Transport or Shared.` };
    if (!work && Number(c.monthly) > 0) return { ...out, why: c.work ? `“${c.work}” is not Teaching, Campus or Office.` : "Say their work in a Work column: Teaching, Campus or Office." };
    if (c.entity && !entity) return { ...out, why: `“${c.entity}” is not one of the two companies' names.` };
    if (c.campus && !campus) return { ...out, why: `“${c.campus}” is not a campus.` };
    if (p.monthly === Number(c.monthly) && p.business === business && p.level === work && p.entity_id === entity && (p.campus_id ?? "") === (campus ?? "")) return { ...out, why: "Nothing to save: it is their salary already." };
    fields.push({ row, staff: p.staff_id, from: month, monthly: c.monthly, business, campus: campus ?? "", entity: entity ?? "", work: work ?? "", why: c.why || `Salary sheet uploaded ${DAY(today)}` });
    return out;
  };
  const rows = got.read.map(judge);
  const go = got.only ? fields.filter((f) => got.only!.has(f.row)) : fields;
  const why = await attempt(go, (tx, f) => tx`select public.finance_salary_set(${f.staff}::uuid, ${`${f.from}-01`}::date, ${f.monthly}::numeric, ${f.business}, ${f.campus || null}::uuid, ${f.entity || null}::uuid, ${f.why}, ${f.work || null})`, got.only !== null);
  if (got.only && !why.size && go.length) {
    revalidatePath("/setup/finance", "layout");
    return { id, saved: { rows: go.length, amount: go.reduce((t, f) => t + Number(f.monthly), 0) }, rows: rows.filter((r) => !go.some((f) => f.row === r.row)).map((r) => (r.ask === undefined ? r : { ...r, why: `Nobody said who “${r.ask}” is.` })) };
  }
  return { id, read: got.read, picked: got.picked, said: got.said, notice: got.only ? "Nothing was saved: something changed since the check. The rows below say what." : undefined, rows: rows.map((r) => (why.has(r.row) ? { ...r, why: why.get(r.row) } : r)) };
}
