// The Children screens' reads (UI-3b): the table of children, a class's picture on one skill, and one child's page. Server only.
// Who sees what is the database's `staff_sees` (lib/reach.ts); a child's name is read through `pii.read_child`, which logs who
// asked. Nothing here decides a state: the graph's `child_skill_state` rows and the school's `child_state` colours are read.
import { sql } from "./db";
import { inSchoolOrder } from "./class-grades";
import { seesClass, workScope, type Who } from "./reach";
import { childTable } from "./queries-children";
import { reportWaits, reportWords } from "./queries-reports";
import { grades, staffList } from "./queries";
import { school, today } from "./queries-coordinator";
import { EngineDown, engineSend } from "./engine";
import { countsOf, found, type Row } from "./children-view";

export type Me = Who & { email: string };

/** With no note for this many days a child is worth a look: the school's setting `children.attention_days`. Without the row only a
 *  child with no note at all is (no number is assumed here). */
export async function attentionDays(): Promise<number> {
  const [r] = await sql<{ days: number | null }[]>`select (select (value)::text::int from config where key = 'children.attention_days') as days`;
  return r.days ?? Number.POSITIVE_INFINITY;
}
/** The last school days "Away lately" counts over. */
export const AWAY_DAYS = 7;

/** The states of children, of both kinds, as a statement to read from. Every statement that reads `child_skill_state` names the kind
 *  it means (tests/test_k2_picture.py): here each is named, and the caller keeps the kind a class is read on (observed if any child has
 *  such rows, else written). */
export const stateRows = (ids: readonly string[]) => sql`
  select * from child_skill_state where kind = 'observed' and child_id = any(${ids as string[]}::uuid[])
  union all
  select * from child_skill_state where kind = 'written' and child_id = any(${ids as string[]}::uuid[])`;

/** Where children stand, a skill a row, to be counted: what an educator saw them do, and the skills their checked answers reach
 *  (`child_set_state`, ADR 0330: a skill set once, at its weakest, of those taught in their class). */
const standings = (ids: readonly string[]) => sql`
  select s.child_id, s.skill_code, cs.colour, s.kind, s.last_seen from child_skill_state s
  join child_state cs on cs.tenant_id = s.tenant_id and cs.code = s.state
  where s.kind = 'observed' and s.child_id = any(${ids as string[]}::uuid[])
  union all
  select w.child_id, w.set_code, w.colour, 'written', w.last_seen from child_set_state w where w.taught and w.child_id = any(${ids as string[]}::uuid[])`;

export type Table = { today: string; days: number; rows: Row[]; classes: { id: string; section: string }[]; /** answers waiting for a person, a class */ answers: Record<string, number> };

type Base = { id: string; class_id: string; section: string; roll_no: string; first_name: string | null; last_name: string | null };
type State = { child_id: string; skill_code: string; colour: string; kind: string; last_seen: string | null };

/** The children of one class, or those a name or Sr. No. finds in every class the person sees (`staff_sees`), with where they are today,
 *  how they are doing, their newest note, their parent report and the notes waiting on them (the engine's `waiting_by_child`, of the
 *  person's own notes in a class they hold; null where the engine did not answer for that class). */
export async function childrenTable(me: Me, only: { classId: string } | { q: string }): Promise<Table> {
  const [{ today, zone }] = await sql<{ today: string; zone: string }[]>`
    select (now() at time zone z.zone)::date::text as today, z.zone
    from (select coalesce((select value #>> '{}' from config where key = 'school.time_zone'), 'UTC') as zone) z`;
  const read = await sql<Base[]>`
    select c.id, c.class_id, c.section, c.roll_no, n.first_name, n.last_name
    from child_now c cross join lateral pii.read_child(c.id, ${me.email}) n
    where c.active and c.class_id is not null and ${seesClass(me, sql`c.section`)} ${"classId" in only ? sql`and c.class_id = ${only.classId}::uuid` : sql``}`;
  const nameOf = (k: Base) => [k.first_name, k.last_name].filter(Boolean).join(" ");
  const kids = "q" in only ? read.filter((k) => found({ name: nameOf(k), roll: k.roll_no }, only.q)) : read;
  const window = await attentionDays();
  if (kids.length === 0) return { today, days: window, rows: [], classes: [], answers: {} };
  const ids = kids.map((k) => k.id);
  const classIds = [...new Set(kids.map((k) => k.class_id))];
  const states = await sql<State[]>`
    select s.child_id, s.skill_code, s.colour, s.kind, (s.last_seen at time zone ${zone})::date::text as last_seen
    from (${standings(ids)}) s`;
  // a child's days (`child_day`: the register's mark, else the attendance report's) say where they are today and how often they were away lately
  const register = await sql<{ child_id: string; today: boolean; here: boolean }[]>`
    with sd as (
      select c.id as class_id, d.on_date, row_number() over (partition by c.id order by d.on_date desc) as n
      from school_class c join school_day d on d.campus_id = c.campus_id and d.kind = 'teaching' and d.on_date <= ${today}::date
      where c.id = any(${classIds}::uuid[]))
    select a.child_id, a.on_date = ${today}::date as today, a.mark = 'present' as here
    from child_day a join child_now c on c.id = a.child_id
    where a.child_id = any(${ids}::uuid[])
      and (a.on_date = ${today}::date or a.on_date in (select on_date from sd where sd.class_id = c.class_id and sd.n <= ${AWAY_DAYS}))`;
  const notes = await newestNotes(ids, zone);

  const registerOf = groupBy(register, (a) => a.child_id);
  const statesOf = groupBy(states, (s) => s.child_id);
  // a class is read on its observed rows if any child of it has them, else its written rows; its skills are those anyone was seen on
  const kindOf = new Map<string, string>();
  const skillsOf = new Map<string, Set<string>>();
  for (const k of kids) {
    const mine = statesOf.get(k.id) ?? [];
    if (mine.some((s) => s.kind === "observed")) kindOf.set(k.class_id, "observed");
    else if (mine.length && !kindOf.has(k.class_id)) kindOf.set(k.class_id, "written");
  }
  const seen = (k: Base) => (statesOf.get(k.id) ?? []).filter((s) => s.kind === (kindOf.get(k.class_id) ?? "observed"));
  for (const k of kids) {
    const set = skillsOf.get(k.class_id) ?? new Set<string>();
    for (const s of seen(k)) set.add(s.skill_code);
    skillsOf.set(k.class_id, set);
  }
  const waiting = await waitingByChild(me, [...new Set(kids.filter((k) => me.classes?.includes(k.section)).map((k) => k.class_id))]);
  // the skill a child most needs help on, their answers waiting and their parent report (`queries-children.childTable`, the one read of
  // them), asked for these classes alone: the whole school's took 15 s on live on a first load (11 Dec 2026)
  const work = await workScope(me);
  const mineToo = [...new Set(kids.map((k) => k.section))].filter((x) => !work.classes || work.classes.includes(x));
  const old = new Map((mineToo.length ? await childTable(me.email, null, { classes: mineToo, note: null }) : []).map((r) => [r.id, r]));
  const rows: Row[] = kids.map((k) => {
    const mine = seen(k);
    const marks = registerOf.get(k.id) ?? [];
    const now = marks.find((a) => a.today);
    const report = old.get(k.id)?.report;
    const said = report && (report.note || report.signed) ? reportWords(report) : null;
    return {
      childId: k.id,
      roll: k.roll_no,
      name: nameOf(k),
      classId: k.class_id,
      section: k.section,
      counts: countsOf(
        mine.map((s) => s.colour),
        skillsOf.get(k.class_id)?.size ?? 0,
      ),
      today: now ? (now.here ? "here" : "away") : null,
      away: marks.length ? marks.filter((a) => !a.here).length : null,
      lastNote: notes?.get(k.id),
      waiting: waiting.has(k.class_id) ? (waiting.get(k.class_id)!.get(k.id) ?? 0) : null,
      // "Needs help" is the red states alone, as the school's words for its colours say (config `state.colours`)
      helpOn: old.get(k.id)?.needs_help ? (old.get(k.id)!.help?.name ?? null) : null,
      report: said ? { words: said.short, waits: !report!.note || reportWaits(report!), done: said.short === "approved" } : null,
    };
  });
  const unordered = [...new Map(kids.map((k) => [k.class_id, k.section])).entries()].map(([id, section]) => ({ id, section }));
  const classes = await inSchoolOrder(unordered, (c) => c.id, (c) => c.section);
  const answers: Record<string, number> = {};
  for (const k of kids) answers[k.class_id] = (answers[k.class_id] ?? 0) + (old.get(k.id)?.waiting ?? 0);
  return { today, days: window, rows, classes, answers };
}


/** The day of the newest note about each child: a note on their own page (through its door, `observations_of`, which leaves out the
 *  withdrawn ones) or a confirmed lesson note. A child whose notes the person may not read is left out, and so is every child when the
 *  read fails: a missing answer is never drawn as "none yet". */
async function newestNotes(ids: readonly string[], zone: string): Promise<Map<string, string | null> | null> {
  try {
    const rows = await sql<{ id: string; day: string | null }[]>`
      with may as (
        select c.id from unnest(${ids as string[]}::uuid[]) c(id)
        where public.my_reach('learning') = 'all' or (public.my_reach('learning') = 'own' and c.id = any(public.my_ids('learning', 'child'))))
      select may.id::text, greatest(
        (select max(o.observed_on) from public.observations_of(may.id) o),
        (select max(a.observed_at at time zone ${zone})::date from activity_observation a where a.child_id = may.id and a.outcome <> 'absent'))::text as day
      from may`;
    return new Map(rows.map((r) => [r.id, r.day]));
  } catch {
    return null;
  }
}

/** One class as a card (ADR 0320): how many children, who is here today, and who teaches it. */
export type ClassCard = { id: string; label: string; grade: string; name: string; campus: string; n: number; here: number; away: number; schoolDay: boolean; educators: string[] };

/** Every class the person sees that has a child in it, in the school's order. Reads no child's name. */
export async function classCards(me: Me): Promise<ClassCard[]> {
  const [rows, g, people] = await Promise.all([
    sql<(Omit<ClassCard, "name" | "educators"> & { teachers: string[] | null })[]>`
      select k.id::text, k.label, k.grade_code as grade, ca.name as campus, count(*)::int as n,
             count(*) filter (where m.here)::int as here, count(*) filter (where not m.here)::int as away,
             school_open_on(k.tenant_id, ${today()}, k.campus_id) as "schoolDay",
             (select array_agg(distinct g.staff_id::text) from staff_role_grant g where g.tenant_id = k.tenant_id and g.school_class_id = k.id and g.role_code = 'class_teacher'
                and g.valid_from <= ${today()} and (g.valid_to is null or g.valid_to > ${today()})) as teachers
      from child_now c join school_class k on k.id = c.class_id join campus ca on ca.id = k.campus_id
      left join lateral (select a.mark = 'present' as here from child_day a where a.child_id = c.id and a.on_date = ${today()}) m on true
      where c.active and ${seesClass(me, sql`c.section`)}
      group by k.id, k.label, k.grade_code, k.campus_id, k.tenant_id, ca.name`,
    grades(),
    staffList(),
  ]);
  const name = new Map(people.map((x) => [x.id, x.name]));
  // a class is said by its grade under its campus's heading; two of one grade there are told apart by their own names
  const alone = (r: { grade: string; campus: string }) => rows.filter((x) => x.grade === r.grade && x.campus === r.campus).length === 1;
  const cards = rows.map(({ teachers, ...r }) => ({ ...r, name: alone(r) ? g.name(r.grade) : r.label, educators: (teachers ?? []).flatMap((t) => name.get(t) ?? []) }));
  return inSchoolOrder(cards, (c) => c.id, (c) => c.label);
}

/** One class's answers waiting for a person, read for that class alone: the same sum as `childrenTable(...).answers`. */
export async function answersWaiting(me: Me, section: string): Promise<number> {
  const work = await workScope(me);
  if (work.classes && !work.classes.includes(section)) return 0;
  return (await childTable(me.email, null, { classes: [section], note: null })).reduce((n, o) => n + (o.waiting ?? 0), 0);
}

function groupBy<T>(xs: readonly T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return m;
}

/** Who teaches a class today, each with what they are on it ("Class educator"), in the roles' own order. */
export async function classEducators(classId: string): Promise<{ id: string; name: string; role: string }[]> {
  const [held, people] = await Promise.all([
    sql<{ id: string; role: string }[]>`
      select g.staff_id::text as id, string_agg(distinct r.label, ', ') as role from staff_role_grant g
      join role r on r.tenant_id = g.tenant_id and r.code = g.role_code
      where g.tenant_id = ${school()} and g.school_class_id = ${classId}::uuid and g.valid_from <= ${today()} and (g.valid_to is null or g.valid_to > ${today()})
      group by g.staff_id order by min(r.ord)`,
    staffList(),
  ]);
  const name = new Map(people.map((x) => [x.id, x.name]));
  return held.flatMap((h) => (name.has(h.id) ? [{ ...h, name: name.get(h.id)! }] : []));
}

/** The educator switch: while `voice.screens_enabled` is off these screens show no child, as the K2 pages never did (the engine
 *  refused them with "Voice notes are not switched on."). Locked by tests/u72-children.spec.ts, migrated from m1-17. */
export async function screensOn(): Promise<boolean> {
  const [r] = await sql<{ on: boolean }[]>`select coalesce((select (value)::text = 'true' from config where key = 'voice.screens_enabled'), false) as on`;
  return r.on;
}
export const SWITCHED_OFF = "Voice notes are not switched on.";

/** Notes waiting on each child, by class, as the engine counts them for the person's own notes (`POST /voice/class-notes`). A class
 *  the engine would not answer for (not held, switch off, engine down) is left out, so its children have no count (an empty cell, never a placeholder). */
async function waitingByChild(me: Me, classIds: string[]): Promise<Map<string, Map<string, number>>> {
  const out = new Map<string, Map<string, number>>();
  await Promise.all(
    classIds.map(async (id) => {
      try {
        const res = await engineSend("/voice/class-notes", { actor: me.email, class_id: id });
        if (!res.ok) return;
        const body = (await res.json()) as { waiting_by_child?: Record<string, number> };
        out.set(id, new Map(Object.entries(body.waiting_by_child ?? {})));
      } catch (e) {
        if (!(e instanceof EngineDown)) throw e;
      }
    }),
  );
  return out;
}
