// Work reach (ADR 0262): who can be told on their phone, the sheet of numbers, and the count on the Work line. Reads go through the
// database's doors (supabase/migrations/20270521120000_work_reach.sql); the sheet's parsing is pure, so a test can read it.
import { sql } from "./db";

export type Reach = { staff_id: string; phone_saved: boolean; phone_ok: boolean; devices: number; confirmed: boolean };
/** Reachable: a phone proved by a test, or a WhatsApp number the person said yes to. Everyone else is "Not reachable". */
export const reachable = (r: Reach | undefined) => !!r && (r.confirmed || (r.phone_saved && r.phone_ok));

export async function staffReach(): Promise<Map<string, Reach>> {
  const rows = await sql<Reach[]>`select staff_id::text, phone_saved, phone_ok, devices, confirmed from public.staff_reach()`;
  return new Map(rows.map((r) => [r.staff_id, r]));
}

export type SheetLine = { name: string; phone: string };
export type Planned = {
  ord: number;
  name: string;
  raw: string;
  staff_id: string | null;
  staff_name: string | null;
  how: "exact" | "close" | null;
  phone: string | null;
  current_phone: string | null;
  status: "new" | "same" | "change" | "no_match" | "two_matches" | "bad_number" | "twice";
  why: string | null;
};
export const SHEET_MOST = 300;

/** Two columns copied from a spreadsheet: tab-separated (or, pasted as text, comma-separated: the number is what follows the last comma). Blank lines go. */
export function parseSheet(text: string): SheetLine[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const tab = l.indexOf("\t");
      if (tab >= 0) return { name: l.slice(0, tab).trim(), phone: l.slice(tab + 1).replace(/\t.*$/, "").trim() };
      const comma = l.lastIndexOf(",");
      if (comma >= 0) return { name: l.slice(0, comma).trim(), phone: l.slice(comma + 1).trim() };
      const m = /^(.*?)[\s]+(\+?[\d][\d\s-]{8,})$/.exec(l);
      return m ? { name: m[1].trim(), phone: m[2].trim() } : { name: l, phone: "" };
    })
    .slice(0, SHEET_MOST);
}

export async function planSheet(lines: SheetLine[]): Promise<Planned[]> {
  return sql<Planned[]>`select ord, name, raw, staff_id::text, staff_name, how, phone, current_phone, status, why
    from public.staff_numbers_plan(${sql.json(lines)})`;
}

import { NO_BADGE, type Badge } from "./work-reach-words";

/** What waits on the person in Work: the number on the menu's Work line and the app icon. Nothing while Work is not open to them. */
export async function workBadge(): Promise<Badge> {
  const [r] = await sql<Badge[]>`select chats, mentions, tasks, total from public.work_badge()`;
  return r ?? NO_BADGE;
}
