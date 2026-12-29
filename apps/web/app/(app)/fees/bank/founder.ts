import { sql } from "@/lib/db";
import type { Business } from "../../setup/finance/words";

// The bank, both ways (ADR 0310). Money out carries salaries, so it comes through a door that answers only a founder; the accounts' names are for whoever uploads.
export type Account = { id: string; name: string; last4: string };
export type Standing = Account & { entity_id: string; entity: string; from: string | null; to: string | null; opens: number | null; closes: number | null; came_in: number; went_out: number; missing: number | null };
export type Guess = { vendor: string; kind: string; business: Business; campus: string | null };
export type Line = { id: string; line_on: string; amount: number; narration: string; reference?: string; account?: string | null; note?: string | null; guess?: Guess | null };
export type OpenBill = { id: string; vendor: string; kind: string; bill_no: string | null; amount: number; paid_on: string | null; due_on: string; tds: boolean };
export type OpenPay = { id: string; who: string | null; month: string; entity: string; amount: number };
export type Kind = { code: string; way: "in" | "out"; name: string; income?: boolean };
export type Done = { id: string; way: "in" | "out"; line_on: string; amount: number; narration: string; who: string | null; was: string };
export type Bank = { accounts: Standing[]; out: Line[]; in: Line[]; bills: OpenBill[]; pay: OpenPay[]; kinds: Kind[]; heads: string[]; done: Done[]; done_n: number };

export async function accountsOf(): Promise<Account[]> {
  return sql<Account[]>`select id::text, name, last4 from public.fee_bank_accounts()`;
}
export async function bankOf(): Promise<Bank> {
  const [r] = await sql<{ g: Bank }[]>`select public.finance_bank_get() as g`;
  return r.g;
}
