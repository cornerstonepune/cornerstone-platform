import { classSaid } from "@/lib/grade-said";
import { sql } from "./db";
import type { Session } from "./auth";
import { seesClass, seesSheet } from "./reach";
import { grades } from "./queries";
import { weekWords } from "./week";
import { weekSql } from "./queries-papers";
import { openIdOf } from "./assessment-ui";
import { school, today } from "./queries-coordinator";

// The search in the bar (goals/s1-subject-class-and-today.yaml, docs/frontend/screens.json `bar`): a typeahead, not a page of
// results. It finds a child, an assessment or a paper code, and offers at most five. What is typed is posted (app/api/search),
// never put in an address and never logged: a child's name never goes into an address, and an address is what a server logs
// (goals/ui4a-staff-and-search.yaml). Only what the person sees is searched (`staff_sees`, goals/own_who_sees_answers.yaml),
// chosen before any name is read; names are read through pii.read_child, which logs who asked.

export type Hit = { label: string; href: string };

export const MOST_SUGGESTIONS = 5;

// Two lookups answered straight from the records, no model (console-by-role map, B1b, 19 Dec 2026): "who is absent today" lists the
// children marked away or on leave today in the classes the person sees; a parent's name finds the family, for those who hold Families.
// Questions in sentences are the assistant's (ADR 0264), not this box's.
const AWAY = /^(who('?s| is| are)? )?(absent|away|on leave)( today)?\??$/i;

async function awayToday(me: Session): Promise<Hit[]> {
  const g = await grades();
  const rows = await sql<{ id: string; name: string; band: string; section: string; status: string }[]>`
    select c.id, n.first_name as name, class_band(c.tenant_id, c.section) as band, c.section, a.mark as status
    from child_day a join child_now c on c.id = a.child_id, lateral pii.read_child(c.id, ${me.email}) n
    where a.on_date = ${today()} and a.mark <> 'present' and c.active and ${seesClass(me, sql`c.section`)}
    order by c.section, n.first_name limit ${MOST_SUGGESTIONS}`;
  if (!rows.length) return [{ label: "No one is marked away today in your classes", href: "/attendance" }];
  return rows.map((r) => ({ label: `${r.status === "leave" ? "On leave" : "Away"} today · ${r.name} · ${g.name(r.band)} · ${r.section}`, href: `/growth/${r.id}` }));
}

async function familiesNamed(q: string): Promise<Hit[]> {
  if (q.length < 3 || /^\d+$/.test(q)) return [];
  const rows = await sql<{ id: string; first: string | null; last: string | null }[]>`
    select distinct on (f.id) f.id::text as id, pp.first_name as first, pp.last_name as last
    from family f join parent p on p.family_id = f.id join pii.parent pp on pp.parent_id = p.id
    where f.tenant_id = ${school()} and strpos(lower(coalesce(pp.first_name, '') || ' ' || coalesce(pp.last_name, '')), lower(${q})) > 0
    order by f.id, p.created_at limit 3`;
  return rows.map((r) => ({ label: `Family · ${[r.first, r.last].filter(Boolean).join(" ")} (parent)`, href: `/setup/families/${r.id}` }));
}

export async function suggest(me: Session, typed: string, rights: readonly string[] = []): Promise<Hit[]> {
  const q = typed.trim().slice(0, 80);
  if (!q) return [];
  if (AWAY.test(q)) return awayToday(me);
  const g = await grades();
  // "Grade 1 Gurukul" names its grade itself; a class with a name of its own has the grade before it
  const said = (band: string, section: string) => (classSaid(section).startsWith(g.name(band)) ? classSaid(section) : `${g.name(band)} · ${section}`);
  const [papers, children, assessments, families] = await Promise.all([
    // a paper by its printed code (CS and six hex), as the page it is printed on
    /^cs[0-9a-f]{6}$/i.test(q)
      ? sql<{ qr: string }[]>`select qr_code as qr from sheet_instance where upper(qr_code) = upper(${q}) and print_status <> 'void' and ${seesSheet(me, sql`id`)}`
      : Promise.resolve([]),
    // (a name that starts with what was typed comes first: "avi" is Avisha before Bhavik)
    // a child by part of their name, or by Sr. No. (roll number), within the classes the person sees
    sql<{ id: string; name: string; band: string; section: string; roll_no: string }[]>`
      select c.id, concat_ws(' ', n.first_name, nullif(n.last_name, '')) as name, class_band(c.tenant_id, c.section) as band, c.section, c.roll_no
      from child_now c, lateral pii.read_child(c.id, ${me.email}) n
      where c.active and c.band is not null and ${seesClass(me, sql`c.section`)} and (${/^\d+$/.test(q)} and c.roll_no = ${q}
                          or position(lower(${q}) in lower(n.first_name || ' ' || n.last_name)) > 0)
      order by position(lower(${q}) in lower(' ' || n.first_name || ' ' || n.last_name)) <> 2,
               position(' ' || lower(${q}) in lower(' ' || n.first_name || ' ' || n.last_name)) = 0,
               c.section, roll_order(c.roll_no), c.roll_no limit ${MOST_SUGGESTIONS}`,
    // an assessment — a class paper given in a week — by the skill or the title it tests, as Assessments lists it
    sql<{ name: string; kind: string; section: string; band: string; week: string | null; set: string }[]>`
      select coalesce(ss.name, t.key ->> 'title', t.code) as name, si.kind, si.section, class_band(si.tenant_id, si.section) as band,
             ${weekSql("si", "t")} as week, coalesce(t.skill_set_code, t.id::text) as set
      from sheet_instance si join sheet_template t on t.id = si.sheet_template_id
      left join skill ss on ss.tenant_id = t.tenant_id and ss.code = t.skill_set_code
      where si.print_status <> 'void' and si.kind in ('practice', 'assessment', 'evaluation') and si.section is not null
        and ${seesSheet(me, sql`si.id`)}
        and position(lower(${q}) in lower(coalesce(ss.name, t.key ->> 'title', t.code))) > 0
      group by 1, 2, 3, 4, 5, 6 order by max(si.created_at) desc limit ${MOST_SUGGESTIONS}`,
    rights.includes("families") ? familiesNamed(q) : Promise.resolve([]),
  ]);
  const hits: Hit[] = [
    ...papers.map((p) => ({ label: `Paper ${p.qr}`, href: `/worksheets/${p.qr}` })),
    ...children.map((c) => ({ label: `${c.name} · ${said(c.band, c.section)} · Sr. No. ${c.roll_no}`, href: `/growth/${c.id}` })),
    ...families,
    ...assessments.map((a) => {
      // the board, narrowed to the class and week, with the assessment open in its panel (page charter B6)
      const key = [a.kind, a.section, a.week ?? "", a.set].join("~");
      const to = new URLSearchParams({ class: a.section, kind: a.kind, ...(a.week ? { week: a.week } : {}), open: `assessment:${openIdOf(key)}` });
      return { label: `Assessment · ${a.name} · ${said(a.band, a.section)} · ${weekWords(a.week)}`, href: `/children/assessments?${to}` };
    }),
  ];
  return hits.slice(0, MOST_SUGGESTIONS);
}
