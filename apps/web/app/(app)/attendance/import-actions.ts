"use server";

// Load attendance report (ADR 0190 item 3): the school's .xlsx goes to `POST /attendance/import`, first as a dry run ("Check the file": nothing is
// written), then, on "Load N rows", for real. The file is read here in memory and sent on; it is never kept or logged, and no answer holds a name.
// The engine refuses anyone but a coordinator; a refusal is said in words.
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { EngineDown, engineSend, engineSendWithin } from "@/lib/engine";
import { mustHold } from "@/lib/rights";

export type DryRun = {
  dry_run: boolean;
  rows: number;
  loaded: number;
  not_loaded: number;
  children: number;
  care_rows: number;
  first_day: string | null;
  last_day: string | null;
  programs: Record<string, number>;
  skipped: { row: number; program: string | null; why: string }[];
};
export type ImportState = { id: string; notice?: string; result?: DryRun } | null;

async function send(form: FormData, dry: boolean): Promise<ImportState> {
  const me = await requireStaff();
  await mustHold("register");
  const id = crypto.randomUUID();
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { id, notice: "Choose the school's attendance export (.xlsx) first." };
  let res: Response;
  try {
    const body = { actor: me.email, file: Buffer.from(await file.arrayBuffer()).toString("base64"), dry_run: dry };
    // A real load writes every row, so the site waits up to 5 minutes for it; the check keeps the usual wait.
    res = dry ? await engineSend("/attendance/import", body) : await engineSendWithin("/attendance/import", body, 280_000);
  } catch (e) {
    if (e instanceof EngineDown) return { id, notice: e.message };
    throw e;
  }
  if (res.status === 403) return { id, notice: "Attendance is loaded by the coordinators. Nothing was read." };
  if (res.status === 422) return { id, notice: "This file cannot be read as the school's attendance export. Nothing was loaded." };
  if (!res.ok) return { id, notice: `The engine refused that (${res.status}). Nothing was loaded.` };
  const result = (await res.json()) as DryRun;
  if (!dry) revalidatePath("/attendance");
  return { id, result };
}

export const checkReport = async (_prev: ImportState, form: FormData) => {
  await mustHold("register");
  return send(form, true);
};
export const loadReport = async (_prev: ImportState, form: FormData) => {
  await mustHold("register");
  return send(form, false);
};
