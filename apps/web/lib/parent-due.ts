import type { Covers } from "@/lib/fee-services";

// A payment a parent has sent and the office has not checked yet leaves the amount to pay, everywhere a parent reads it (30 Dec 2026): Home
// said "₹60,000 to pay now" and Fees offered "Pay ₹60,000 by UPI" while ₹10,000 of it was being checked, so a parent could pay twice.
// This is the one place that works it out; it moves no balance, which only the office's Accept does.

type Line = { amount: number; covers: Covers; due_on: string; state: "checking" | "not_paid" };
type Claim = { amount: number; status: string; covers?: Covers | null };
const paise = (n: number) => Math.round(n * 100);

/** The lines with how much of each is being checked and how much is left to pay. A claim covers what it was sent for (all of it when it names
 *  nothing), what falls due first before the rest; `state` is "checking" only for a line with nothing left to pay. */
export function lessChecking<L extends Line>(lines: readonly L[], claims: readonly Claim[]): (L & { checking: number; left: number })[] {
  const out = lines.map((l) => ({ l, checking: 0 }));
  const first = [...out].sort((a, b) => a.l.due_on.localeCompare(b.l.due_on));
  // a claim that names what it is for is counted before one that may be for anything
  const sent = claims.filter((c) => c.status === "submitted").sort((a, b) => Number(!a.covers) - Number(!b.covers));
  for (const c of sent) {
    let rest = paise(c.amount);
    for (const x of first) {
      if (c.covers && x.l.covers !== c.covers) continue;
      const took = Math.min(rest, paise(x.l.amount) - x.checking);
      x.checking += took;
      rest -= took;
    }
  }
  return out.map(({ l, checking }) => {
    const left = paise(l.amount) - checking;
    return { ...l, checking: checking / 100, left: left / 100, state: left > 0 ? "not_paid" : "checking" };
  });
}

/** Each account with how much of what is due on it is being checked: its own lines' share, the oldest year first, as the lines are paid. */
export function accountsChecking<F extends { service: string; due_now: number }>(fees: readonly F[], due: readonly { account: string; checking: number }[]): (F & { checking: number })[] {
  const rest = new Map<string, number>();
  for (const l of due) rest.set(l.account, (rest.get(l.account) ?? 0) + paise(l.checking));
  return fees.map((f) => {
    const took = Math.min(rest.get(f.service) ?? 0, paise(f.due_now));
    rest.set(f.service, (rest.get(f.service) ?? 0) - took);
    return { ...f, checking: took / 100 };
  });
}
