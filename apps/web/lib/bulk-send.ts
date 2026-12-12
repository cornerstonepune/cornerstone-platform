// The two steps of every bulk upload (ADR 0220), for each upload's own server actions to call once they have checked the right of its page: the file
// read here in memory and sent to the engine to check (`POST /bulk/{kind}/check`, nothing kept), then the rows the person kept sent to save
// (`POST /bulk/{kind}/load`, all or none). The file is never kept or logged. Every refusal is said in the engine's words.
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { columnsOf, requiredOf, SPECS, type BulkKind } from "@/lib/bulk-kinds";
import { readRows, type FileRow } from "@/lib/csv";
import { EngineDown, engineSend, engineSendWithin } from "@/lib/engine";
import { said } from "@/lib/money-queue";

export type RowKind = "ready" | "choice" | "already" | "no";
export type Verdict = {
  row: number;
  cells: Record<string, string>;
  kind: RowKind;
  why?: string;
  goes?: string;
  /** expenses: the category suggested or typed, the school's categories, and the sub-categories each offers */
  category?: string | null;
  subcategory?: string | null;
  options?: string[];
  subs?: Record<string, string[]>;
};
export type CheckState = { id: string; notice?: string; rows?: Verdict[] } | null;
export type SaveState = { notice?: string; saved?: number } | null;
export type Kept = FileRow & { choice?: Record<string, string | boolean> };

const NO_FILE = "Choose the file first: a .csv, as the template is.";

/** Whether this person may use the upload at all, by the engine's own rule, asked before a file is chosen; null when the engine does not answer. */
export async function mayBulk(kind: BulkKind, email: string): Promise<boolean | null> {
  try {
    const res = await engineSend(`/bulk/${kind}/may`, { actor: email });
    return res.ok ? ((await res.json()) as { may: boolean }).may : null;
  } catch (e) {
    if (e instanceof EngineDown) return null;
    throw e;
  }
}

/** Every row of the file, as the engine would save it; nothing is kept. */
export async function checkBulk(kind: BulkKind, form: FormData): Promise<CheckState> {
  const me = await requireStaff();
  const id = crypto.randomUUID();
  const spec = SPECS[kind];
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { id, notice: NO_FILE };
  const read = readRows(await file.text(), columnsOf(spec), requiredOf(spec));
  if ("refused" in read) return { id, notice: read.refused };
  let res: Response;
  try {
    // a check saves every row and takes it back: a long file is given the wait a save has
    res = await engineSendWithin(`/bulk/${kind}/check`, { actor: me.email, rows: read.rows }, 120_000);
  } catch (e) {
    if (e instanceof EngineDown) return { id, notice: e.message };
    throw e;
  }
  if (!res.ok) return { id, notice: await said(res) };
  return { id, rows: ((await res.json()) as { rows: Verdict[] }).rows };
}

/** The rows the person kept, saved all together, or none of them when one no longer passes. */
export async function saveBulk(kind: BulkKind, form: FormData, after: string): Promise<SaveState> {
  const me = await requireStaff();
  let rows: Kept[];
  try {
    rows = JSON.parse(String(form.get("rows") ?? "[]")) as Kept[];
  } catch {
    return { notice: "Nothing was saved: check the file again." };
  }
  if (!rows.length) return { notice: "No row is ready to save." };
  let res: Response;
  try {
    res = await engineSendWithin(`/bulk/${kind}/load`, { actor: me.email, rows }, 120_000);
  } catch (e) {
    if (e instanceof EngineDown) return { notice: e.message };
    throw e;
  }
  if (res.status === 409) {
    const detail = ((await res.json()) as { detail?: { message?: string } }).detail;
    return { notice: detail?.message ?? "Nothing was saved: check the file again." };
  }
  if (!res.ok) return { notice: await said(res) };
  revalidatePath(after);
  return { saved: ((await res.json()) as { rows: Verdict[] }).rows.length };
}

