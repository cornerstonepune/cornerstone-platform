import { sql } from "@/lib/db";
import { pagesOff } from "@/lib/parent-pages";
import { school } from "@/lib/queries-coordinator";
import { rates, ZONE } from "./data";

// Tell parents (ADR 0280): the families to tell that a month's daycare and clubs are open, and the WhatsApp message each parent gets
// with their own sign-in link. Reads only; the link is made by the press (`invite/[parent]/route.ts`), never by looking at the list.

export type TellParent = { id: string; first: string; link: string | null; opened: boolean };
/** `waiting`: "Daycare" and the clubs a child had last month and the parent has not yet booked for this one (ADR 0284). */
export type TellFamily = {
  id: string;
  name: string;
  kids: { id: string; first: string; daycare: "parent" | "office" | null; clubs: string[]; clubByParent: boolean; waiting: string[] }[];
  parents: TellParent[];
  /** a parent of the family was sent a link by the office since the month's booking opened */
  told: boolean;
};
export type InviteWords = { waiting: string; new: string; campus: string };

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
const monthOf = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
/** The day `n` days into the month before `month` ("YYYY-MM"); 0 is that month's last day. */
const before = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, n === 0 ? m - 1 : m - 2, n)).toISOString().slice(0, 10);
};
const list = (names: readonly string[], word: string) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} ${word} ${names[names.length - 1]}`);

/** What the message needs beside the family: the words (config `care.invite`), the month's last booking day, and the one campus when set. */
export type InviteCard = { words: InviteWords; opens: string; closes: string; campus: { name: string; from: string } | null };
const withoutReport = (text: string) => text.split("\n").filter((l) => !l.includes("*Report a problem*")).join("\n");
export async function inviteCard(month: string): Promise<InviteCard | null> {
  const [{ window }, [row]] = await Promise.all([
    rates(),
    sql<{ words: InviteWords | null; campus: string | null; from: string | null; late: string | null }[]>`
      select (select value from config where tenant_id = ${school()} and key = 'care.invite') as words, c.name as campus, g.value ->> 'from' as "from",
        (select value ->> ${month} from config where tenant_id = ${school()} and key = 'care.late_close') as late
      from (select 1) one left join config g on g.tenant_id = ${school()} and g.key = 'care.campus' left join campus c on c.id = (g.value ->> 'campus_id')::uuid`,
  ]);
  if (!row?.words || !window) return null;
  // the line about "Report a problem" goes with that link while messages are switched off
  const helps = !(await pagesOff()).has("messages");
  const words = helps ? row.words : { ...row.words, waiting: withoutReport(row.words.waiting), new: withoutReport(row.words.new) };
  const last = before(month, 0);
  const usual = before(month, window.closes_on_day);
  // a month the school keeps open longer closes on its own day, which may be after it began (config `care.late_close`)
  const closes = row.late ?? (usual > last ? last : usual);
  return { words, opens: before(month, window.opens_on_day), closes, campus: row.campus && row.from ? { name: row.campus, from: row.from } : null };
}

/** The message one parent gets: `waiting` for a family with last month's places still to book, else `new`. */
export function inviteText(card: InviteCard, month: string, parent: string, kids: TellFamily["kids"], link: string): string {
  const waiting = kids.filter((k) => k.waiting.length);
  const campus = card.campus ? card.words.campus.replaceAll("{from}", monthOf(card.campus.from)).replaceAll("{name}", card.campus.name) : "";
  const said: Record<string, string> = {
    parent,
    month: monthOf(`${month}-01`),
    last: monthOf(before(month, 1)),
    closes: day(card.closes),
    due: day(card.closes > before(month, 0) ? card.closes : before(month, 0)),
    waiting: list(waiting.map((k) => k.first), "and"),
    kids: list(kids.map((k) => k.first), "or"),
    campus,
    link,
  };
  // one pass, so a name or the link is never read as a placeholder
  return (waiting.length ? card.words.waiting : card.words.new).replace(/\{(\w+)\}/g, (all, k: string) => said[k] ?? all);
}

/** Every family with a child on the roll and what each child has in `month` ("YYYY-MM"): places first, then by name. `one`: only that
 *  parent's family. Names through `pii.read_child`, which writes who read them. */
export async function tellFamilies(month: string, since: string, actor: string, one?: string): Promise<TellFamily[]> {
  const first = `${month}-01`;
  const [kids, parents] = await Promise.all([
    sql<{ family: string; name: string | null; id: string; first: string; office: boolean | null; clubs: string[]; clubByParent: boolean; waits: boolean; had: string[] }[]>`
      select fc.family_id::text as family, nullif(pii.family_name(fc.family_id), '') as name, fc.child_id::text as id, n.first_name as first, case when v.status = 'booked' then v.by_office end as office,
             coalesce(k.clubs, '{}') as clubs, coalesce(k.by_parent, false) as "clubByParent",
             coalesce(v.status = 'proposed', exists (
               select 1 from care_booking l where l.child_id = fc.child_id and l.month = (${first}::date - interval '1 month')::date and l.status = 'booked'
                 and not exists (select 1 from care_booking x where x.supersedes = l.id))) as waits,
             coalesce((
               select array_agg(cl.name order by cl.name) from club_place p join club cl on cl.id = p.club_id and cl.active
               where p.child_id = fc.child_id and p.from_month = ${first}::date and p.to_month < p.from_month and not cl.name = any(coalesce(k.clubs, '{}'))), '{}') as had
      from family_child fc join child c on c.id = fc.child_id and c.active
      cross join lateral pii.read_child(fc.child_id, ${actor}) n
      left join care_booking v on v.child_id = fc.child_id and v.month = ${first}::date
        and not exists (select 1 from care_booking x where x.supersedes = v.id)
      left join lateral (
        select array_agg(cl.name order by cl.name) as clubs, bool_or(p.joined_by like 'parent %') as by_parent
        from club_place p join club cl on cl.id = p.club_id
        where p.child_id = fc.child_id and p.from_month <= ${first}::date and (p.to_month is null or p.to_month >= ${first}::date)) k on true
      where fc.tenant_id = ${school()} and (${one ?? null}::uuid is null or fc.family_id = (select family_id from parent where id = ${one ?? null}::uuid))
      order by n.first_name, fc.child_id`,
    sql<{ family: string; id: string; first: string; link: string | null; opened: boolean }[]>`
      select p.family_id::text as family, p.id::text as id, pp.first_name as first, l.made::text as link, coalesce(l.opened, false) as opened
      from parent p join pii.parent pp on pp.parent_id = p.id
      left join lateral (
        select (s.at at time zone ${ZONE()})::date as made, case when w.expires_at is null then w.first_opened_at is not null else w.used_at is not null end as opened
        from parent_wa_link w cross join lateral (select coalesce(w.sent_at, w.created_at) as at) s
        where w.parent_id = p.id and w.made_by is not null and w.closed_by is null and (s.at at time zone ${ZONE()})::date >= ${since}::date
        order by s.at desc limit 1) l on true
      where p.tenant_id = ${school()} and length(regexp_replace(coalesce(pp.phone, ''), '\\D', '', 'g')) >= 10
        and (${one ?? null}::uuid is null or p.family_id = (select family_id from parent where id = ${one ?? null}::uuid))
      order by p.created_at, p.id`,
  ]);
  const P = Map.groupBy(parents, (p) => p.family);
  const has = (f: TellFamily) => f.kids.some((k) => k.daycare || k.clubs.length || k.waiting.length);
  return [...Map.groupBy(kids, (k) => k.family)]
    .map(([id, ks]): TellFamily => {
      const ps = (P.get(id) ?? []).map((p) => ({ id: p.id, first: p.first, link: p.link, opened: p.opened }));
      return {
        id,
        name: ks[0].name ?? ps[0]?.first ?? "Family",
        kids: ks.map((k) => ({ id: k.id, first: k.first, daycare: k.office === null ? null : k.office ? "office" : "parent", clubs: k.clubs, clubByParent: k.clubByParent, waiting: [...(k.waits ? ["Daycare"] : []), ...k.had] })),
        parents: ps,
        told: ps.some((p) => p.link !== null),
      };
    })
    .sort((a, b) => Number(has(b)) - Number(has(a)) || a.name.localeCompare(b.name));
}
