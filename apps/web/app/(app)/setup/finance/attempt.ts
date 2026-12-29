import type { Sql } from "postgres";
import { together } from "@/lib/db";
import { refusal } from "@/lib/work";

class Undo extends Error {}
/** A refusal the database gave in words (a rule of a finance door, or a value it cannot hold), not a fault of the connection. */
const said = (e: unknown) => /^(P0001|22|23)/.test((e as { code?: string } | null)?.code ?? "");

/**
 * Writes the rows one after another in one transaction, through the same doors as typing them, and says why each refused row was refused (ADR 0309).
 * A check (`save` false) is the save itself, undone at the end, so what it promises is what the save does, repeats inside the file included.
 * A save with any refusal is undone whole.
 */
export async function attempt<R extends { row: number }>(rows: R[], write: (tx: Sql, r: R) => Promise<unknown>, save: boolean): Promise<Map<number, string>> {
  const why = new Map<number, string>();
  try {
    await together(async (tx) => {
      for (const r of rows) {
        await tx`savepoint one_row`;
        try {
          await write(tx as unknown as Sql, r);
          await tx`release savepoint one_row`;
        } catch (e) {
          if (!said(e)) throw e;
          await tx`rollback to savepoint one_row`;
          why.set(r.row, refusal(e));
        }
      }
      if (!save || why.size) throw new Undo();
    });
  } catch (e) {
    if (!(e instanceof Undo)) throw e;
  }
  return why;
}
