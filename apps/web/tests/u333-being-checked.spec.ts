import { expect, test } from "@playwright/test";
import { accountsChecking, lessChecking } from "../lib/parent-due";
import { paymentsWaiting } from "../lib/today-school";

// U333: a payment a parent has sent and the office has not checked leaves the amount to pay, everywhere, from one place (lib/parent-due.ts).
const line = (key: string, covers: "school" | "care", amount: number, due_on: string) => ({ key, covers, amount, due_on, state: "not_paid" as const });
const sent = (amount: number, covers: "school" | "care" | null = null) => ({ amount, covers, status: "submitted" });

test("₹10,000 being checked of ₹60,000 leaves ₹50,000 to pay", () => {
  const [l] = lessChecking([line("a", "school", 60000, "2026-12-15")], [sent(10000, "school")]);
  expect(l).toMatchObject({ checking: 10000, left: 50000, state: "not_paid" });
});

test("a line is being checked only when nothing of it is left to pay", () => {
  const [l] = lessChecking([line("a", "school", 60000, "2026-12-15")], [sent(60000)]);
  expect(l).toMatchObject({ checking: 60000, left: 0, state: "checking" });
});

test("a payment covers what it was sent for, what fell due first before the rest", () => {
  const got = lessChecking([line("late", "school", 500.5, "2027-01-15"), line("care", "care", 300, "2026-12-01"), line("first", "school", 100, "2026-12-15")], [sent(200, "school")]);
  expect(got.map((l) => [l.key, l.left])).toEqual([["late", 400.5], ["care", 300], ["first", 0]]);
});

test("a payment already accepted or refused changes nothing here: the account itself holds it", () => {
  const [l] = lessChecking([line("a", "school", 100, "2026-12-15")], [{ ...sent(50), status: "accepted" }, { ...sent(50), status: "rejected" }]);
  expect(l.left).toBe(100);
});

test("an account says no more is being checked than it owes", () => {
  const got = accountsChecking([{ service: "school", due_now: 40 }, { service: "school", due_now: 100 }], [{ account: "school", checking: 60 }]);
  expect(got.map((a) => a.checking)).toEqual([40, 20]);
});

test("payments to check are one row for the office, and no row when there are none", () => {
  expect(paymentsWaiting(0)).toEqual([]);
  expect(paymentsWaiting(2)).toMatchObject([{ key: "pay", n: 2, many: "2 payments" }]);
});
