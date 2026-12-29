import { DAY_MONTH, dashed } from "@/lib/week";
import { sql } from "@/lib/db";

// The 1:1 log's reads (ADR 0277). Every one goes through a database door that decides who sees what: the person it is about, who held it,
// and the school's coordinators, heads and founders. The table itself is in `pii`, out of the website's reach.

export type Person = { staff_id: string; name: string | null; role_code: string; last_on: string | null; talks: number; open: number; late: number };
export type Talk = { id: string; with_staff: string; with_name: string | null; held_by: string; held_name: string | null; held_on: string; summary: string; actions: number; open: number };
export type Action = { task_id: string; title: string; owner_id: string | null; owner: string | null; due_on: string | null; state: string; done_at: string | null };
export type OneTalk = { id: string; with_staff: string; with_name: string | null; held_by: string; held_name: string | null; held_on: string; words: string | null; summary: string; signed_at: string; actions: Action[] };
export type Open = { task_id: string; title: string; owner_id: string | null; owner: string | null; due_on: string | null; held_on: string };

export async function mayHold(): Promise<boolean> {
  const [r] = await sql<{ ok: boolean }[]>`select public.one_to_one_may_hold() as ok`;
  return r?.ok === true;
}

export async function people(): Promise<Person[]> {
  return sql<Person[]>`select staff_id::text, name, role_code, last_on::text, talks, open, late from public.one_to_one_people()`;
}

export async function talks(withStaff: string | null): Promise<Talk[]> {
  return sql<Talk[]>`
    select id::text, with_staff::text, with_name, held_by::text, held_name, held_on::text, summary, actions, open
    from public.one_to_one_list(${withStaff}::uuid)`;
}

export async function talk(id: string): Promise<OneTalk | null> {
  const [r] = await sql<{ g: OneTalk | null }[]>`select public.one_to_one_get(${id}::uuid) as g`;
  return r?.g ?? null;
}

export async function stillOpen(withStaff: string): Promise<Open[]> {
  return sql<Open[]>`
    select task_id::text, title, owner_id::text, owner, due_on::text, held_on::text from public.one_to_one_open_actions(${withStaff}::uuid)`;
}

export const DAY = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).replace(DAY_MONTH, dashed);
