import { sql } from "./db";
import { EngineDown, engineGet } from "./engine";

// Whose paper a page is, and the one rule every write about an answer or a paper is held to: a page the engine doubts is this child's (the
// same photograph on two copies, another child's code) is not written on, and its paper is not signed off, until a person has said whose
// it is. The engine decides (w3_read/whose_paper.py); this asks it.

/** Whose paper a page is (`GET /capture/{id}/proof`): the screen shows it and decides nothing. */
export type Proof = {
  scan: string;
  copy: number | null;
  copies: number | null;
  page: number;
  pages: number;
  code: string | null;
  printed_with: string;
  problem: { kind: string; text: string } | null;
  choice: "theirs" | "not_theirs" | null;
  chosen_by: string | null;
  may_confirm: boolean;
};
/** → the page's proof, or nothing where the engine could not be asked (down, slow, or it knows no such scan). */
export async function proofOf(capture: string, page: number): Promise<Proof | undefined> {
  try {
    const res = await engineGet(`/capture/${capture}/proof?page=${page}`);
    return res.ok ? ((await res.json()) as Proof) : undefined;
  } catch (e) {
    if (e instanceof EngineDown) return undefined;
    throw e;
  }
}

export type Page = { capture_id: string; file_page: number };
const CANNOT_CHECK = "Could not check whose page this is: nothing was saved; try again.";
/** → why nothing may be written on these pages, and which page it is, or null where every one is the child's. A page the engine could not
 *  be asked about is not a page that passed: that is a refusal too (`page` absent), never a yes. */
export async function notTheirs(rows: Page[]): Promise<{ said: string; page?: Page } | null> {
  const pages = [...new Map(rows.map((r) => [`${r.capture_id}/${r.file_page}`, r])).values()];
  const proofs = await Promise.all(pages.map((r) => proofOf(r.capture_id, r.file_page).catch(() => undefined)));
  if (proofs.some((p) => !p)) return { said: CANNOT_CHECK };
  const page = pages.find((_, i) => !proofs[i]!.may_confirm);
  return page ? { said: `Page ${page.file_page} of this paper may be another child's: say whose page it is before anything is written on it.`, page } : null;
}

/** The page of its scan each live answer of a paper is on (its file's page: a copy can start part-way through a file). `on`: the
 *  connection of a transaction already begun, where one is (lib/db.ts `together`). */
export const pagesOf = (paper: string, on: typeof sql = sql) => on<(Page & { id: string })[]>`
  select r.id, r.capture_id,
         coalesce((r.raw_read::jsonb ->> 'file_page')::int, (r.raw_read::jsonb ->> 'page')::int, (i.spec ->> 'page')::int, 1) as file_page
  from item_result r join capture c on c.id = r.capture_id join item i on i.id = r.item_id
  where c.sheet_instance_id = ${paper}::uuid and c.superseded_by is null order by r.created_at, r.id`;
