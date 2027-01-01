// What /notices reads (ADR 0193, ADR 0257: notices and messages are one page). Two kinds of row become one list:
// - a notice published straight to the Home page (`school_notice`, written only through `notice_publish`/`notice_withdraw`);
// - a message to parents (`parent_message`, ADR 0243), which may also go on the Home page: its Home notice is the row's own, so a
//   notice some message made is never listed twice.
// Rows only, never a parent's name or address.
import { sql } from "@/lib/db";
import { staffList } from "@/lib/queries";
import { school, today } from "@/lib/queries-coordinator";
import { messages, type Message } from "../messages/data";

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

/** Where a row stands: `waiting` (a message not yet sent), `sending`, `live` (on the Home page now, or just sent), `past`, `stopped`. */
export type Stand = "waiting" | "sending" | "live" | "past" | "stopped";

export type Row = {
  key: string;
  day: string; // the event's day, else when it was written or sent: "YYYY-MM-DD"
  title: string;
  grades: string[] | null;
  narrowed: boolean; // campus, class or fees also narrowed who it reached
  care: string | null; // the month whose daycare families it is for, "2027-01"
  careWaits: boolean; // of that month, only the families who have not yet confirmed
  ways: string[]; // home, email, whatsapp
  file: string | null;
  emails: [number, number] | null; // sent, of
  whatsapp: [number, number] | null;
  families: number | null;
  by: string;
  stand: Stand;
  notice: Notice | null; // the Home notice, when there is one: Withdraw acts on it
  message: Message | null; // the message, when it is one: Test, Approve and Stop act on it
};

/** Every notice and message as one list, newest first. */
export async function noticeRows(): Promise<{ rows: Row[]; names: Map<string, string> }> {
  const [ns, ms, names, noticeOf] = await Promise.all([
    notices(),
    messages(),
    staffNames(),
    sql<{ id: string; notice_id: string }[]>`select id::text, notice_id::text from parent_message where tenant_id = ${school()} and notice_id is not null`,
  ]);
  const byId = new Map(ns.map((n) => [n.id, n]));
  const made = new Set<string>();
  const link = new Map(noticeOf.map((r) => [r.id, r.notice_id]));
  const rows: Row[] = ms.map((m) => {
    const nid = link.get(m.id) ?? null;
    const n = nid ? (byId.get(nid) ?? null) : null;
    if (nid) made.add(nid);
    const a = m.audience as { grades?: string[]; campuses?: string[]; classes?: string[]; fees?: string | null; care?: string | null; care_waits?: boolean; on?: string };
    const stand: Stand =
      m.state === "draft" ? "waiting" : m.state === "sending" ? "sending" : m.state === "stopped" ? "stopped" : n ? (n.withdrawn_at || !n.live ? "past" : "live") : "past";
    return {
      key: `m-${m.id}`,
      day: n?.on_date ?? a.on ?? (m.approved_at ?? m.created_at).slice(0, 10),
      title: m.title,
      grades: a.grades?.length ? a.grades : null,
      narrowed: Boolean(a.campuses?.length || a.classes?.length || a.fees),
      care: a.care ?? null,
      careWaits: a.care_waits === true,
      ways: m.channels,
      file: m.file_name,
      emails: m.channels.includes("email") && m.state !== "draft" ? [m.email_sent, m.email_all] : null,
      whatsapp: m.channels.includes("whatsapp") && m.state !== "draft" ? [m.whatsapp_sent, m.whatsapp_all] : null,
      families: m.state === "draft" ? null : m.families || null,
      by: names.get(m.created_by) ?? "",
      stand,
      notice: n,
      message: m,
    };
  });
  for (const n of ns) {
    if (made.has(n.id)) continue;
    rows.push({
      key: `n-${n.id}`,
      day: n.on_date ?? n.published_at.slice(0, 10),
      title: n.title,
      grades: n.grades,
      narrowed: false,
      care: null,
      careWaits: false,
      ways: ["home"],
      file: null,
      emails: null,
      whatsapp: null,
      families: null,
      by: names.get(n.published_by) ?? "",
      stand: n.withdrawn_at || !n.live ? "past" : "live",
      notice: n,
      message: null,
    });
  }
  const when = (r: Row) => r.message?.created_at ?? r.notice?.published_at ?? r.day;
  rows.sort((x, y) => (when(y) > when(x) ? 1 : when(y) < when(x) ? -1 : 0));
  return { rows, names };
}
