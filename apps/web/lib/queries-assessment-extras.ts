// What the Assessments page adds to an assessment's own row (goals/asm_assessments_page.yaml): the name an educator chose
// for it, the files read that its printed codes belong to, and the photographed pages of a child's paper. Names no child.
import { schoolZone } from "./school-clock";
import { sql, TENANT_SLUG } from "./db";
import { seesRun, seesSheet, type Who } from "./reach";
import { matchFiles } from "./assessment-steps";
import { papersCte, setKeySql, weekSql } from "./queries-papers";
import { paperHref } from "./assessment-ui";

const kidsCte = () => sql`kids as materialized (select id, roll_no, section from child_now)`;
/** Whether another child's paper of the same assessment has this one's roll number (a child since moved to a class where it is theirs): the
 *  paper's address then names the copy. `p` is a row of the copy's child, roll, kind, class, week and set;
 *  `kids` is read once for all of them, by the query it stands in. */
const sharesRoll = (p: ReturnType<typeof sql>) => sql`exists (
  select 1 from sheet_instance o join sheet_template ot on ot.id = o.sheet_template_id join kids och on och.id = o.child_id
  where o.print_status <> 'void' and o.child_id <> ${p}.child_id and och.roll_no = ${p}.roll and coalesce(o.kind, 'earlier') = ${p}.kind
    and coalesce(o.section, och.section) is not distinct from ${p}.section and ${weekSql("o", "ot")} is not distinct from ${p}.week
    and ${setKeySql("o", "ot")} is not distinct from ${p}.set)`;

const CODE = /^CS[0-9A-F]{6}$/i;

/** The newest name an educator gave each assessment, by its key; an assessment never named has none (append-only:
 *  each a row of the one history log, table `assessment`, op `name`). */
export async function chosenNames(keys: string[]): Promise<Map<string, string>> {
  if (!keys.length) return new Map();
  const rows = await sql<{ key: string; name: string }[]>`
    select distinct on (row_id) row_id as key, after ->> 'name' as name from change_log
    where table_name = 'assessment' and op = 'name' and row_id = any(${keys})
      and tenant_id = (select id from tenant where slug = ${TENANT_SLUG})
    order by row_id, at desc, id desc`;
  // a name set back to nothing is no name: the paper is called what it was made as (ADR 0333)
  return new Map(rows.filter((r) => r.name).map((r) => [r.key, r.name]));
}

/** The last files read, each listed against the assessment its codes belong to (`rows`: key and the codes of its
 *  copies); a file whose codes belong to no paper the school printed is listed apart, to be said as not matched. */
export async function fileLinks(rows: readonly { key: string; qrs: string[] }[], me: Who, n = 40) {
  // only the files the person sees (`staff_sees`): theirs, or holding a paper they see
  const runs = await sql<{ trigger: string | null; copies: { code?: string }[] }[]>`
    select trigger, coalesce(result -> 'copies', '[]'::jsonb) as copies from flow_run r
    where flow = 'read-scan' and status <> 'running' and ${seesRun(me, sql`r`)} order by started_at desc limit ${n}`;
  // a run that read nothing at all (it stopped before any copy) is no file to match
  const scans = runs.filter((r) => r.copies.length).map((r) => ({
    file: (r.trigger ?? "").split(": ").slice(1).join(": ") || "a scan",
    codes: r.copies.flatMap((c) => (c.code && CODE.test(c.code) ? [c.code.toUpperCase()] : [])),
  }));
  const all = [...new Set(scans.flatMap((s) => s.codes))];
  const known = new Set(
    all.length ? (await sql<{ qr: string }[]>`select qr_code as qr from sheet_instance where qr_code = any(${all})`).map((r) => r.qr.toUpperCase()) : [],
  );
  const owner = new Map(rows.flatMap((r) => (r.qrs ?? []).map((q) => [q.toUpperCase(), r.key] as const)));
  return matchFiles(scans, owner, known);
}

/** For papers that are read: the scan each is on and the pages of the file its answers were found on. */
export async function pagesOf(paperIds: string[]): Promise<Map<string, { capture: string; pages: number[] }>> {
  if (!paperIds.length) return new Map();
  const rows = await sql<{ id: string; capture: string; pages: number[] }[]>`
    select k.sheet_instance_id as id, (array_agg(k.id order by k.created_at desc))[1] as capture,
           array_agg(distinct coalesce((r.raw_read::jsonb ->> 'file_page')::int, (r.raw_read::jsonb ->> 'page')::int, 1)) as pages
    from capture k join item_result r on r.capture_id = k.id
    where k.sheet_instance_id = any(${paperIds}::uuid[]) and k.superseded_by is null
    group by k.sheet_instance_id`;
  return new Map(rows.map((r) => [r.id, { capture: r.capture, pages: [...r.pages].sort((a, b) => a - b) }]));
}

/** Who approved each copy of an assessment and on what day, and the day each was made: what the approval ledger and the second pack say. */
export async function packFacts(ids: string[]): Promise<{ id: string; roll: string | null; approved_by: string | null; approved_on: string | null; made_on: string }[]> {
  if (!ids.length) return [];
  // the days are the school's, by its clock (config `school.time_zone`), never a zone written here
  const zone = await schoolZone();
  return sql`
    select si.id, c.roll_no as roll, si.approved_by, to_char(si.approved_at at time zone ${zone}, 'YYYY-MM-DD') as approved_on,
           to_char(si.created_at at time zone ${zone}, 'YYYY-MM-DD') as made_on
    from sheet_instance si left join child_now c on c.id = si.child_id
    where si.id = any(${ids}::uuid[]) order by si.approved_at nulls last, si.created_at`;
}

/** The scan a copy was read from: when it was put in, how many pages it has, and whether the code read off it is the copy's own. */
export async function scanFacts(sheetId: string): Promise<{ on: string; pages: number; own: boolean } | null> {
  const zone = await schoolZone();
  const [r] = await sql<{ on: string; pages: number; own: boolean }[]>`
    select to_char(c.created_at at time zone ${zone}, 'YYYY-MM-DD HH24:MI') as on, c.pages, c.qr_read = si.qr_code as own
    from capture c join sheet_instance si on si.id = c.sheet_instance_id
    where c.sheet_instance_id = ${sheetId}::uuid and c.superseded_by is null order by c.created_at desc limit 1`;
  return r ?? null;
}

/** The paper screen's address for each of these copies (by sheet id), for those a person sees and that are a child's own. */
export async function paperScreensOf(ids: string[], me: Who): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  // the copies' own rows, the way papersCte names them (kind, class, week, set): not papersCte itself, which works out every paper
  // in the school first (a child's page asked it for a handful of copies: ~1 s of the page on live, 10 Dec 2026)
  const rows = await sql<{ id: string; kind: string; section: string | null; week: string | null; set: string | null; roll: string | null; copy: string | null }[]>`
    with ${kidsCte()}, mine as materialized (
    select si.id, si.child_id, si.qr_code, coalesce(si.kind, 'earlier') as kind, coalesce(si.section, ch.section) as section, ${weekSql("si", "t")} as week,
           ${setKeySql("si", "t")} as set, ch.roll_no as roll
    from sheet_instance si join sheet_template t on t.id = si.sheet_template_id join child_now ch on ch.id = si.child_id
    where si.id = any(${ids}::uuid[]) and si.print_status <> 'void' and ${seesSheet(me, sql`si.id`)})
    select id, kind, section, week, set, roll, case when ${sharesRoll(sql`mine`)} then qr_code end as copy from mine`;
  return new Map(rows.filter((r) => r.roll).map((r) => [r.id, paperHref([r.kind, r.section ?? "", r.week ?? "", r.set ?? ""].join("~"), r.roll!, r.copy)]));
}

// ---- the old addresses, answered with the screen that took their place (308) ----

type Where = { qr?: string; sheet?: string; result?: string };
/** Where an old paper address now lives: the paper screen of the copy a paper code, a sheet or one answer belongs to, else null (not a child's copy, or not seen). */
export async function paperScreenOf(by: Where, me: Who): Promise<{ href: string; answer?: string } | null> {
  const [r] = await sql<{ kind: string; section: string | null; week: string | null; set: string | null; roll: string | null; copy: string | null }[]>`
    with ${papersCte()}, ${kidsCte()}, mine as (
    select kind, section, week, set_key as set, roll_no as roll, child_id, qr from papers
    where child_id is not null and ${seesSheet(me, sql`id`)} and (
      (${by.qr ?? null}::text is not null and qr = ${by.qr ?? null})
      or (${by.sheet ?? null}::uuid is not null and id = ${by.sheet ?? null}::uuid)
      or (${by.result ?? null}::uuid is not null and id = (select c.sheet_instance_id from item_result r join capture c on c.id = r.capture_id where r.id = ${by.result ?? null}::uuid)))
    limit 1)
    select kind, section, week, set, roll, case when ${sharesRoll(sql`mine`)} then qr end as copy from mine`;
  if (!r?.roll) return null;
  return { href: paperHref([r.kind, r.section ?? "", r.week ?? "", r.set ?? ""].join("~"), r.roll, r.copy), answer: by.result };
}

/** The parent notes each assessment still waits to have signed, by its key (ADR 0196: each child's newest note; a parent sees a
 *  note only once an educator has signed it). An assessment with none to sign is not in the map. Names no child. */
export async function notesToSign(keys: string[]): Promise<Map<string, number>> {
  if (!keys.length) return new Map();
  const rows = await sql<{ key: string; n: number }[]>`
    select assessment_key as key, count(*)::int as n
    from (select distinct on (child_id, assessment_key) assessment_key, approved_by from parent_note
          where assessment_key = any(${keys}::text[]) order by child_id, assessment_key, created_at desc) n
    where approved_by is null group by assessment_key`;
  return new Map(rows.map((r) => [r.key, r.n]));
}
