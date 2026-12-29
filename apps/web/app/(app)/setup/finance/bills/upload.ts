"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { mustHold } from "@/lib/rights";
import { attempt } from "../attempt";
import { financeSetup } from "../data";
import { flat, type Read } from "../sheet";
import { sent } from "../upload-read";
import type { Judged, UploadState } from "../upload-types";
import { DAY, MONTH } from "../words";
import { campuses } from "../books/data";
import { BILL_COLS, businessOf, kindOf, named } from "./columns";
import { billsOf } from "./data";

type Fields = { row: number; vendor: string; kind: string; bill_no: string; billed_on: string; due_on: string; for_month: string; amount: string; gst: string; business: string; campus: string; entity: string; note: string; paid_on: string; paid_ref: string; tds: string };

/** An expense sheet read, checked or saved (ADR 0309). A row goes through the same two doors as a bill typed by hand, so a repeat, a wrong date or a missing company is refused in the same words. */
export async function uploadBills(_prev: UploadState, form: FormData): Promise<UploadState> {
  await requireStaff();
  await mustHold("finance");
  const id = crypto.randomUUID();
  const got = await sent(form, BILL_COLS, ["business", "entity"]);
  if ("refused" in got) return { id, notice: got.refused };
  const [{ kinds }, setup, places] = await Promise.all([billsOf(null), financeSetup(), campuses()]);
  const fields: Fields[] = [];
  const judge = ({ row, cells: c, bad }: Read): Judged => {
    const picked = got.picked[c.what];
    const kind = kindOf(c.what, kinds) ?? (picked && kinds.includes(picked) ? picked : null);
    const business = c.business ? businessOf(c.business) : got.said.business;
    const entity = c.entity ? named(c.entity, setup.entities) : (setup.businesses.find((b) => b.code === business)?.entity_id ?? got.said.entity);
    const campus = c.campus ? named(c.campus, places) : "";
    const billed_on = c.billed_on || c.paid_on;
    const for_month = c.for_month || billed_on.slice(0, 7);
    const paid = c.paid_on ? `Paid ${/^\d{4}-/.test(c.paid_on) ? DAY(c.paid_on) : c.paid_on}` : "To pay";
    const out: Judged = {
      row, amount: Number(c.amount) || 0,
      shows: [c.vendor, [kind ?? c.what, c.note].filter(Boolean).join(" · "), [/^\d{4}-\d{2}$/.test(for_month) ? MONTH(for_month) : "", paid, c.paid_ref].filter(Boolean).join(" · "), setup.entities.find((e) => e.id === entity)?.name ?? c.entity],
    };
    if (bad) return { ...out, why: `${bad}.` };
    if (c.business && !business) return { ...out, why: `“${c.business}” is not School, Daycare, Clubs, Transport or Shared.` };
    if (c.entity && !entity) return { ...out, why: `“${c.entity}” is not one of the two companies' names.` };
    if (c.campus && !campus) return { ...out, why: `“${c.campus}” is not a campus.` };
    if (!billed_on) return { ...out, why: "It needs the bill's date or the day it was paid." };
    if (!kind) return { ...out, ask: c.what };
    fields.push({ row, vendor: c.vendor, kind, bill_no: c.bill_no, billed_on, due_on: c.due_on || c.paid_on || billed_on, for_month, amount: c.amount, gst: c.gst, business: business ?? "", campus: campus ?? "", entity: entity ?? "", note: c.note, paid_on: c.paid_on, paid_ref: c.paid_ref, tds: c.tds });
    return out;
  };
  const rows = got.read.map(judge);
  const go = got.only ? fields.filter((f) => got.only!.has(f.row)) : fields;
  const why = await attempt(
    go,
    async (tx, b) => {
      const [{ id }] = await tx<{ id: string }[]>`select public.finance_bill_add(${b.vendor}, ${b.kind}, ${b.bill_no || null}, ${b.billed_on}::date, ${b.due_on}::date, ${`${b.for_month}-01`}::date,
        ${b.amount || null}::numeric, ${b.gst || null}::numeric, ${b.business}, ${b.campus || null}::uuid, ${b.entity || null}::uuid, ${b.note || null}) as id`;
      if (b.paid_on) await tx`select public.finance_bill_pay(${id}::uuid, ${b.paid_on}::date, ${b.paid_ref}, ${b.tds || null}::numeric)`;
    },
    got.only !== null,
  );
  const base = { id, read: got.read, picked: got.picked, said: got.said };
  if (got.only && !why.size && go.length) {
    revalidatePath("/setup/finance", "layout");
    return { id, saved: { rows: go.length, amount: go.reduce((t, f) => t + Number(f.amount), 0) }, rows: rows.filter((r) => !go.some((f) => f.row === r.row)).map((r) => (r.ask === undefined ? r : { ...r, why: `Nobody said what “${flat(r.ask) ? r.ask : "nothing written"}” is.` })) };
  }
  return { ...base, notice: got.only ? "Nothing was saved: something changed since the check. The rows below say what." : undefined, rows: rows.map((r) => (why.has(r.row) ? { ...r, why: why.get(r.row) } : r)) };
}
