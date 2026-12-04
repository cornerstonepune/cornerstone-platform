import { EngineDown, engineGet } from "@/lib/engine";

export { proofOf, type Proof } from "@/lib/whose-page";

// What the engine says about one scan, for the paper screen's answer panel. The engine down is not the page down: nothing is offered then.

/** A wrong answer no named mistake explains, with Jev's shortlist and every named mistake of its operation (`GET /capture/{id}/mistakes`, ADR 0036). */
export type Unnamed = { answer: string; shortlist: [string, number][]; options: string[]; why: string };
/** The right answer as the engine stores it, and who changed it from what (`GET /capture/{id}/keys`, ADR 0045). */
export type Key = { right: string; was: string | null; by: string | null; at: string | null };
async function read<T>(path: Parameters<typeof engineGet>[0], none: T): Promise<T> {
  try {
    const res = await engineGet(path);
    return res.ok ? ((await res.json()) as T) : none;
  } catch (e) {
    if (e instanceof EngineDown) return none;
    throw e;
  }
}

export const unnamedOn = (capture: string) => read<Record<string, Unnamed>>(`/capture/${capture}/mistakes`, {});
export const keysOn = (capture: string) => read<Record<string, Key>>(`/capture/${capture}/keys`, {});

/** Which pages of a scan the engine found a photograph of, and in words why not (`GET /capture/{id}/pages`): a page that is another page again is never drawn as its own. */
type PageFound = { page: number; found: boolean; said: string | null };
export const pageLost = async (capture: string, page: number): Promise<string | undefined> =>
  (await read<PageFound[]>(`/capture/${capture}/pages`, [])).find((p) => p.page === page && !p.found)?.said ?? undefined;
