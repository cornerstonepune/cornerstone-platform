import { gateFor, readOffers } from "@/lib/curriculum-screens";
import { deadline } from "@/lib/deadline";
import { lessonsToConfirm } from "@/lib/lessons-to-confirm";
import { asksWaiting, skillsWaiting } from "@/lib/queries-people";
import { home, waitsOn, whereIs } from "@/lib/studio";

// What waits on the person, for the curriculum's tabs (layout.tsx): the same counts To review and the Studio show, read after the page
// (the tabs stream in behind it), each with its own short deadline: a slow or refused read leaves its tab without a number, never the page.
const QUICK_MS = 3_000;
const quietly = async (work: Promise<number>) => {
  try {
    return await deadline(work, QUICK_MS);
  } catch {
    return undefined;
  }
};

/** To review: the machine's offers and lessons (behind the curriculum's gate), the engine's questions and the skills to approve, as page.tsx counts them. */
export async function reviewCount(email: string): Promise<number | undefined> {
  return quietly(
    (async () => {
      const gate = await gateFor(email);
      const [offers, asks, lessons, skills] = await Promise.all([
        gate ? readOffers(email).then((o) => o.length) : 0,
        asksWaiting().then((r) => r.reduce((s, x) => s + x.n, 0)),
        gate ? lessonsToConfirm().then((l) => l.length) : 0,
        skillsWaiting(),
      ]);
      return offers + asks + lessons + skills;
    })(),
  );
}

/** The Studio: the curricula whose next step waits on this person (its "Waiting on you"). */
export async function studioCount(email: string): Promise<number | undefined> {
  return quietly(home(email).then((h) => h.builds.filter((b) => waitsOn(h.me, b, whereIs(b.steps).waiting)).length));
}

const KEEP_MS = 10 * 60_000;
const said = new Map<string, { at: number; counts: Promise<[number | undefined, number | undefined]> }>();

/** Both counts as they stood in the last ten minutes. The question bank reads the whole bank, so it does not count again on every open, and
 *  its tabs still say what the other tabs say (page check 69: they lost their numbers there). */
export function lastCounts(email: string) {
  const had = said.get(email);
  if (had && Date.now() - had.at < KEEP_MS) return had.counts;
  const counts = Promise.all([reviewCount(email), studioCount(email)]);
  said.set(email, { at: Date.now(), counts });
  void counts.then((c) => c.includes(undefined) && said.delete(email)); // one that could not be read is asked again
  return counts;
}
