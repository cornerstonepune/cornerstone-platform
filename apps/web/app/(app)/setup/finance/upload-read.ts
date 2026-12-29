import { readSheet, type Col, type Read } from "./sheet";

const object = (s: FormDataEntryValue | null): Record<string, string> => {
  try {
    const v = JSON.parse(String(s ?? "{}"));
    return v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x ?? "")])) : {};
  } catch {
    return {};
  }
};
export type Sent = { read: Read[]; picked: Record<string, string>; said: Record<string, string>; only: Set<number> | null };

/** What the upload form sent: a file to read, or the rows it read before with what was chosen since; and, for a save, the rows to save. Never kept, never logged. */
export async function sent(form: FormData, cols: Col[], says: string[]): Promise<Sent | { refused: string }> {
  const said = Object.fromEntries(says.map((k) => [k, String(form.get(k) ?? "")]));
  const file = form.get("file");
  if (file instanceof File) {
    if (!file.size) return { refused: "Choose the file first." };
    const got = readSheet(file.name, Buffer.from(await file.arrayBuffer()), cols);
    return "refused" in got ? got : { read: got.rows, picked: {}, said, only: null };
  }
  let read: Read[] = [];
  let only: number[] | null = null;
  try {
    const rows: unknown = JSON.parse(String(form.get("read") ?? "[]"));
    read = (Array.isArray(rows) ? rows : []).slice(0, 300).map((r) => ({ row: Number(r?.row), cells: Object.fromEntries(cols.map((c) => [c.key, String(r?.cells?.[c.key] ?? "")])), ...(r?.bad ? { bad: String(r.bad) } : {}) }));
    if (form.get("save")) only = (JSON.parse(String(form.get("save"))) as unknown[]).map(Number);
  } catch {}
  return read.length ? { read, picked: object(form.get("picked")), said, only: only && new Set(only) } : { refused: "Choose the file again." };
}
