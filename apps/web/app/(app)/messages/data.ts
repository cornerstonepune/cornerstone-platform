// What /messages reads (ADR 0243): the choices of who a message is for (grades, campuses and classes with how many families each has
// now), and the messages written so far with how many went each way. Rows only, never a parent's name or address.
import { sql } from "@/lib/db";
import { school, today } from "@/lib/queries-coordinator";

export type Choice = { id: string; name: string; families: number; grade: string };
/** `waiting`: the families of the month who have not yet confirmed its daycare or clubs. */
export type CareMonth = Omit<Choice, "grade"> & { waiting: number };
export type Choices = { grades: Choice[]; campuses: Choice[]; classes: Choice[]; /** months with a daycare list, this one on: id "2027-01", name "January" */ care: CareMonth[]; total: number };

/** `forCare`: a month (YYYY-MM) the daycare list named, offered even while nobody has booked it yet. */
export async function choices(forCare?: string): Promise<Choices> {
  const fam = sql`
    select fc.family_id, c.band, g.campus_id, c.class_id
    from family_child fc join child_now c on c.id = fc.child_id and c.active left join child_grade g on g.child_id = c.id
    where fc.tenant_id = ${school()}`;
  const [grades, campuses, classes, care, [{ total }]] = await Promise.all([
    sql<Choice[]>`with f as (${fam}) select gr.code as id, coalesce(gr.name, gr.code) as name, gr.code as grade, count(distinct f.family_id)::int as families
      from grade gr join f on f.band = gr.code where gr.tenant_id = ${school()} group by gr.code, gr.name, gr.ord order by gr.ord`,
    sql<Choice[]>`with f as (${fam}) select cp.id::text as id, cp.name, '' as grade, count(distinct f.family_id)::int as families
      from campus cp join f on f.campus_id = cp.id where cp.tenant_id = ${school()} group by cp.id, cp.name order by cp.name`,
    sql<Choice[]>`with f as (${fam}) select sc.id::text as id, sc.label as name, sc.grade_code as grade, count(distinct f.family_id)::int as families
      from school_class sc join f on f.class_id = sc.id where sc.tenant_id = ${school()} group by sc.id, sc.grade_code, sc.label order by 3, 2`,
    sql<CareMonth[]>`
      with held as (
        select b.month, fc.family_id from care_booking b join child_now c on c.id = b.child_id and c.active join family_child fc on fc.child_id = b.child_id
        where b.tenant_id = ${school()} and b.status <> 'cancelled' and b.month >= date_trunc('month', ${today()})::date
          and not exists (select 1 from care_booking n where n.supersedes = b.id)
      ), named as (select month from held union select d from (select ${forCare ? `${forCare}-01` : null}::date as d) x where d >= date_trunc('month', ${today()})::date)
      select to_char(m.month, 'YYYY-MM') as id, to_char(m.month, 'FMMonth') as name, (select count(distinct h.family_id)::int from held h where h.month = m.month) as families,
        (select r.families from public.message_reach(jsonb_build_object('care', to_char(m.month, 'YYYY-MM'), 'care_waits', true)) r) as waiting
      from named m order by m.month limit 3`,
    sql<{ total: number }[]>`with f as (${fam}) select count(distinct family_id)::int as total from f`,
  ]);
  return { grades, campuses, classes, care, total };
}

export type Message = {
  id: string;
  title: string;
  body: string;
  link: string | null;
  channels: string[];
  audience: Record<string, unknown>;
  state: "draft" | "sending" | "sent" | "stopped";
  template_state: "submitted" | "approved" | "rejected" | null;
  template_reason: string | null;
  file_name: string | null;
  file_mime: string | null;
  tested_at: string | null;
  approved_at: string | null;
  created_at: string;
  created_by: string;
  approved_by: string | null;
  families: number;
  email_sent: number;
  email_all: number;
  whatsapp_sent: number;
  whatsapp_all: number;
  failed: number;
  queued: number;
};

/** The last 100 messages, newest first, with each way's sends counted. */
export async function messages(): Promise<Message[]> {
  return [
    ...(await sql<Message[]>`
      select m.id::text, m.title, m.body, m.link, m.channels, m.audience, m.state, m.template_state, m.template_reason, m.file_name, m.file_mime,
             m.tested_at::text, m.approved_at::text, m.created_at::text, m.created_by::text, m.approved_by::text,
             count(distinct s.family_id)::int as families,
             count(*) filter (where s.channel = 'email' and s.state = 'sent')::int as email_sent,
             count(*) filter (where s.channel = 'email')::int as email_all,
             count(*) filter (where s.channel = 'whatsapp' and s.state = 'sent')::int as whatsapp_sent,
             count(*) filter (where s.channel = 'whatsapp')::int as whatsapp_all,
             count(*) filter (where s.state = 'failed')::int as failed,
             count(*) filter (where s.state = 'queued')::int as queued
      from parent_message m left join parent_message_send s on s.message_id = m.id
      where m.tenant_id = ${school()} group by m.id order by m.created_at desc limit 100`),
  ];
}

/** Whether the person is an Owner today: only an Owner approves a message to parents (the database checks it again). */
export async function isOwner(staffId: string): Promise<boolean> {
  const [r] = await sql<{ yes: boolean }[]>`
    select exists (select from staff s where s.id = ${staffId}::uuid and s.role_code = 'owner')
        or exists (select from staff_role_grant g where g.staff_id = ${staffId}::uuid and g.role_code = 'owner'
                   and g.valid_from <= ${today()} and (g.valid_to is null or g.valid_to > ${today()})) as yes`;
  return Boolean(r?.yes);
}

/** The families a message reached and how, for the family's own page. */
export async function messagesOfFamily(family: string): Promise<{ id: string; title: string; channel: string; state: string; sent_at: string | null }[]> {
  return [
    ...(await sql<{ id: string; title: string; channel: string; state: string; sent_at: string | null }[]>`
      select m.id::text, m.title, s.channel, s.state, s.sent_at::text from parent_message_send s join parent_message m on m.id = s.message_id
      where s.family_id = ${family}::uuid order by coalesce(s.sent_at, s.created_at) desc limit 50`),
  ];
}
