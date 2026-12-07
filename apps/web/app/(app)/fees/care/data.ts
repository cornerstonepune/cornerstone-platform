import { school } from "@/lib/queries-coordinator";

// SO-care, the office's desk (/fees/care, frames 8–9; ADRs 0157, 0159; ticket #1137). Reads only: every number is the
// database's (`pii.parent_account` for what a family owes now, `care_booking` for a month's fee) or the engine's month
// (`GET /fees/care/{month}`, #1134). Names only through `pii.read_child` and `pii.parent`, for the 'everything' group.
// SKELETON (seed of #1137): the shapes are fixed; the builder writes the bodies. `school()` keeps every read to this school.
void school;

/** A parent's payment claim waiting for the office, oldest first. Money as the database's text. */
export type Claim = {
  id: string;
  sent: string; // the claim's created_at, school day, ISO
  parent: string; // the claiming parent's first and last name (pii.parent)
  relation: string | null;
  amount: string; // what the parent says they paid
  paidOn: string; // ISO
  reference: string;
  owedNow: string; // pii.parent_account(parent).due_now
  usedBefore: boolean; // the reference is on another claim or a fee_payment of this school
};

/** One child's standing booking for the month, from the engine's month, with the child's name. */
export type Booking = {
  childId: string;
  name: string;
  campus: string;
  week: string;
  hoursADay: string;
  fee: string;
  payment: "Paid" | "Checking" | "Not paid";
};

export type Rate = { id: string; fromMonths: number; toMonths: number | null; rupees: string; from: string };
export type BookingWindow = { opens_on_day: number; closes_on_day: number; opens_at: string; closes_at: string; step_minutes: number };

/** The school's submitted claims, oldest first. */
export async function claimsToCheck(): Promise<Claim[]> {
  return [];
}

/** One claim of this school, any status, or null (never another school's). */
export async function claim(id: string): Promise<(Claim & { status: string; reason: string | null }) | null> {
  void id;
  return null;
}

/** The month's bookings (`month` is YYYY-MM): the engine's rows with names; and the children not rebooked. */
export async function bookings(month: string, actor: string): Promise<{ rows: Booking[]; notRebooked: string[] }> {
  void month;
  void actor;
  return { rows: [], notRebooked: [] };
}

/** The rate card as rows, newest first, and the booking window (config `care.booking_window`). */
export async function rates(): Promise<{ rates: Rate[]; window: BookingWindow | null }> {
  return { rates: [], window: null };
}
