// What /notices reads (ADR 0193): the school's notices through `school_notice` (school-wide, so staff read it directly; writes are only
// the doors `notice_publish` and `notice_withdraw`, in actions.ts), the staff's names through `staffList()`.
import { sql } from "@/lib/db";
import { staffList } from "@/lib/queries";
import { school, today } from "@/lib/queries-coordinator";

export type Notice = {
  id: string;
  title: string;
  body: string;
  on_date: string | null;
  until_date: string;
  grades: string[] | null;
  published_at: string;
  published_by: string;
  withdrawn_at: string | null;
  live: boolean;
};

/** Newest first, the last 100: live ones are those not withdrawn and not past their last day. */
export async function notices(): Promise<Notice[]> {
  return [
    ...(await sql<Notice[]>`
      select id::text, title, body, on_date::text, until_date::text, grades, published_at::text, published_by::text, withdrawn_at::text,
             (withdrawn_at is null and until_date >= ${today()}) as live
      from school_notice where tenant_id = ${school()} order by published_at desc limit 100`),
  ];
}

export async function staffNames(): Promise<Map<string, string>> {
  return new Map((await staffList()).map((s) => [s.id ?? "", s.name]));
}
