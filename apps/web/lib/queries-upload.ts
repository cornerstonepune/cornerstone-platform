/**
 * Upload papers (ADR 0184): the files read in the last 7 days that the person sees (`seesRun`, as `lastScans`), what each came to,
 * where each page went by assessment, the pages that wait on a person, and the copies a waiting page may be placed on. A child is a
 * class and Sr. No., never a name; a copy of a child the person does not see is counted and never named. The engine places pages:
 * this only reads what it kept on each run (`result.copies`, `result.given`).
 */
import { sql } from "./db";
import type { Session } from "./auth";
import { seesCapture, seesRun, seesSheet, seesUploader } from "./reach";

type Copy = {
  copy: number;
  pages: number[];
  code?: string;
  child_id: string | null;
  skipped?: boolean;
  why?: string;
  capture_id?: string;
  no_code?: number[];
  printed?: number[];
  typed?: number[];
  given?: number[];
  missing?: number[];
  template_id?: string | null;
};
type Given = { page: number; child_id?: string; code?: string; skip?: boolean };
type Run = { id: string; file: string; when: string; status: "running" | "ok" | "error"; pages: number | null; mine: boolean; copies: Copy[]; given: Given[] };

/** An assessment as the Assessments page names it: its key, its name, its subject's code and its copies' paper codes. */
export type AssessmentRef = { key: string; name: string; subject: string | null; qrs: string[]; /** every paper code, spares and extras too */ all: string[] };

export type WentRow = {
  id: string;
  kind: "assessment" | "another" | "aside" | "unread";
  assessment: AssessmentRef | null;
  /** why copies were not read (kind `unread`) */
  why: string | null;
  file: string;
  classes: string[];
  rolls: string[];
  papers: number | null;
  pages: number;
  qr: number;
  printed: number;
  byYou: number;
  toCheck: number;
};
export type Waiting = { run: string; file: string; page: number; running: boolean };
export type Offer = { assessment: string; copies: { code: string; who: string; short: boolean }[] };
export type Upload = {
  files: number;
  pages: number;
  placedPages: number;
  placedPapers: number;
  toCheck: number;
  toCheckOn: number;
  waiting: Waiting[];
  rows: WentRow[];
  offers: Offer[];
  reading: boolean;
  /** more files were read than are shown: only the latest are */
  capped: boolean;
};

const CHILD = (k?: { section: string; roll_no: string }) => (k ? `${k.section} · Sr. No. ${k.roll_no}` : "a child");
const rollSort = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

/** Sr. No. as a range ("1–12") where there are more than two, else listed. */
export const rollsSaid = (rolls: string[]): string => {
  const r = [...new Set(rolls)].sort(rollSort);
  return r.length > 2 ? `${r[0]}–${r[r.length - 1]}` : r.join(", ");
};

const SHOWN = 200;

export async function uploadWeek(me: Session, assessments: AssessmentRef[]): Promise<Upload> {
  const read = await sql<Run[]>`
    select r.id, coalesce(result ->> 'file', substr(trigger, strpos(trigger, ': ') + 2)) as file,
           to_char(started_at at time zone (select value #>> '{}' from config where key = 'school.time_zone'), 'DD-Mon-YYYY HH24:MI') as when,
           status, (result ->> 'pages')::int as pages, ${seesUploader(me, sql`r.uploaded_by`)} as mine,
           coalesce(result -> 'copies', '[]'::jsonb) as copies, coalesce(result -> 'given', '[]'::jsonb) as given
    from flow_run r
    where flow = 'read-scan' and started_at > now() - interval '7 days' and ${seesRun(me, sql`r`)}
    order by started_at desc limit ${SHOWN + 1}`;
  const capped = read.length > SHOWN;
  // a file read again is one file: the reading that stands is the one going on, else the newest that finished, else the newest (as `byFile`, queries-scans.ts)
  const byFile = new Map<string, Run[]>();
  for (const r of read.slice(0, SHOWN)) byFile.set(r.file, [...(byFile.get(r.file) ?? []), r]);
  const runs = [...byFile.values()].map((all) => all.find((r) => r.status === "running") ?? all.find((r) => r.status === "ok") ?? all[0]);

  const copies = runs.flatMap((r) => r.copies);
  const kidIds = [...new Set(copies.flatMap((c) => (c.child_id ? [c.child_id] : [])))];
  const kids = new Map(
    (kidIds.length ? await sql<{ id: string; section: string; roll_no: string }[]>`select id, section, roll_no from child_now where id = any(${kidIds}::uuid[])` : []).map((k) => [k.id, k]),
  );
  const captures = [...new Set(copies.flatMap((c) => (c.capture_id ? [c.capture_id] : [])))];
  const seen = new Set(
    (captures.length ? await sql<{ id: string }[]>`select id::text from unnest(${captures}::uuid[]) as k(id) where ${seesCapture(me, sql`k.id`)}` : []).map((c) => c.id),
  );
  const shown = (r: Run, c: Copy) => (c.capture_id ? seen.has(c.capture_id) : r.mine);

  // each copy's paper code: the code it was read by, or the paper printed for that child on the worksheet it names
  const asked = runs.flatMap((r, ri) => r.copies.flatMap((c, ci) => (c.child_id && c.code && c.code !== "?" ? [{ i: `${ri}.${ci}`, child: c.child_id, code: c.code, tpl: c.template_id ?? null }] : [])));
  const qrOf = new Map(
    (asked.length
      ? await sql<{ i: string; qr: string }[]>`
          select distinct on (k.i) k.i, si.qr_code as qr
          from jsonb_to_recordset(${sql.json(asked)}::jsonb) as k(i text, child uuid, code text, tpl text)
          join sheet_instance si on si.qr_code = k.code or (si.child_id = k.child and (si.sheet_template_id::text = k.tpl
            or exists (select 1 from sheet_template t where t.id = si.sheet_template_id and t.code = k.code)))
          order by k.i, coalesce(si.qr_code = k.code, false) desc, si.created_at desc`
      : []
    ).map((x) => [x.i, x.qr.toUpperCase()]),
  );
  const owner = new Map(assessments.flatMap((a) => [...a.qrs, ...a.all].map((q) => [q.toUpperCase(), a] as const)));

  const standing = new Map<string, number>();
  for (const s of captures.length
    ? await sql<{ capture_id: string; waiting: number }[]>`
        select r.capture_id, count(*) filter (where a.standing = 'waiting' and not exists (select 1 from answer_left_out x where x.item_result_id = a.item_result_id))::int as waiting
        from answer_standing a join item_result r on r.id = a.item_result_id where r.capture_id = any(${captures}::uuid[]) group by r.capture_id`
    : [])
    standing.set(s.capture_id, s.waiting);

  const rows: WentRow[] = [];
  const waiting: Waiting[] = [];
  const touched = new Map<string, AssessmentRef>();
  const shortQr = new Set<string>();
  let placedPages = 0;
  let otherPages = 0;
  let placedPapers = 0;
  let toCheck = 0;
  const toCheckOn = new Set<string>();

  runs.forEach((r, ri) => {
    const base = { file: r.file, classes: [], rolls: [], papers: 0, pages: 0, qr: 0, printed: 0, byYou: 0, toCheck: 0, assessment: null, why: null };
    const groups = new Map<string, WentRow>();
    const group = (id: string, make: Partial<WentRow>) => {
      let g = groups.get(id);
      if (!g) {
        g = { id: `${r.id}:${id}`, kind: "assessment", ...base, classes: [], rolls: [], ...make } as WentRow;
        groups.set(id, g);
        rows.push(g);
      }
      return g;
    };
    const given = new Map(r.given.map((g) => [g.page, g]));
    const aside = [...given.values()].filter((g) => g.skip).length;
    if (aside) group("aside", { kind: "aside", papers: null, pages: aside, byYou: aside });

    r.copies.forEach((c, ci) => {
      const placed = new Set(r.given.map((g) => g.page));
      for (const n of c.no_code ?? [])
        if (!placed.has(n) && !waiting.some((w) => w.run === r.id && w.page === n)) waiting.push({ run: r.id, file: r.file, page: n, running: r.status === "running" });
      if (c.skipped && c.code === "?") return;
      if (!shown(r, c)) {
        if (c.skipped) return;
        const g = group("another", { kind: "another", papers: 0 });
        g.papers! += 1;
        g.pages += c.pages.length;
        g.qr += c.pages.length;
        return;
      }
      if (c.skipped || !c.child_id) {
        const g = group(`unread:${c.why ?? ""}`, { kind: "unread", why: c.why ?? "no child named", papers: 0 });
        g.papers! += 1;
        g.pages += c.pages.length;
        otherPages += c.pages.length;
        return;
      }
      const qr = qrOf.get(`${ri}.${ci}`);
      const a = qr ? owner.get(qr) : undefined;
      if (a) touched.set(a.key, a);
      if (qr && c.missing?.length) shortQr.add(qr);
      const k = kids.get(c.child_id);
      const g = group(`a:${a?.key ?? c.code ?? ""}`, { kind: "assessment", assessment: a ?? null, why: a ? null : (c.code ?? null), papers: 0 });
      const printed = c.printed?.length ?? 0;
      const byYou = (c.typed?.length ?? 0) + (c.given?.length ?? 0);
      g.papers! += 1;
      g.pages += c.pages.length;
      g.printed += printed;
      g.byYou += byYou;
      g.qr += Math.max(0, c.pages.length - printed - byYou);
      if (k) {
        if (!g.classes.includes(k.section)) g.classes.push(k.section);
        g.rolls.push(k.roll_no);
      }
      const n = c.capture_id ? (standing.get(c.capture_id) ?? 0) : 0;
      g.toCheck += n;
      if (n && a) toCheckOn.add(a.key);
      toCheck += n;
      placedPages += c.pages.length;
      placedPapers += 1;
    });
  });

  // the copies a waiting page may be placed on: those of the assessments the files touched, of children the person sees
  const qrs = [...touched.values()].flatMap((a) => a.qrs);
  const found = qrs.length
    ? await sql<{ qr: string; section: string; roll_no: string }[]>`
        select si.qr_code as qr, c.section, c.roll_no from sheet_instance si join child_now c on c.id = si.child_id
        where si.qr_code = any(${qrs}) and ${seesSheet(me, sql`si.id`)}
        order by c.section, roll_order(c.roll_no), c.roll_no`
    : [];
  const offers = [...touched.values()].flatMap((a): Offer[] => {
    const mine = new Set(a.qrs.map((q) => q.toUpperCase()));
    const list = found.filter((f) => mine.has(f.qr.toUpperCase())).map((f) => ({ code: f.qr, who: CHILD(f), short: shortQr.has(f.qr.toUpperCase()) }));
    return list.length ? [{ assessment: a.name, copies: [...list.filter((x) => x.short), ...list.filter((x) => !x.short)] }] : [];
  });

  return {
    files: runs.length,
    // the pages this person has to account for: placed, not read, or waiting; set-aside and other classes' pages are in neither count
    pages: placedPages + otherPages + waiting.length,
    placedPages,
    placedPapers,
    toCheck,
    toCheckOn: toCheckOn.size,
    waiting,
    rows,
    offers,
    reading: runs.some((r) => r.status === "running"),
    capped,
  };
}
