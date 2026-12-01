/**
 * Papers the engine makes for a browser test (the u131 specs): a class practice, class assessment or home assessment for a class of the test's
 * own, one paper for all or each child's own, waiting for approval unless said. Made by the engine itself, as the maker makes them.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import type postgres from "postgres";
import { assessmentHref } from "../lib/assessment-ui";
import { aClass } from "./rows";

const ENGINE = path.resolve(__dirname, "../../../packages/engine");
export const WEEK = "2091-W06";
const ASK = [
  { skill_set: "MUL.2D1D", level: "Medium", n: 4 },
  { skill_set: "ADD.2D2D", level: "Easy", n: 2 },
];
const MAKE = `
import json, sys
from engine.core import db
from engine.w2_print import maker
a = json.loads(sys.argv[1])
with db.connect() as conn:
    made = maker.make(conn, a["section"], a["children"], a["week"], a["kind"], a["way"], "e2e", a["ask"], approve=False)
    conn.commit()
print(json.dumps(made["qrs"]))`;

const EDIT = `
import json, sys
from engine.core import db
from engine.w2_print import edit_others, edit_paper
a = json.loads(sys.argv[1])
with db.connect() as conn:
    if a["n"]:
        ids = [q["id"] for q in edit_paper.review(conn, a["qr"])["questions"]]
        edit_paper.remove(conn, a["qr"], ids[a["n"] - 1], a["by"])
    else:
        edit_others.apply_to_others(conn, a["qr"], a["qrs"], a["by"])
    conn.commit()`;
const engineEdits = (a: { by: string; qr: string; n: number; qrs: string[] }) => execFileSync(path.join(ENGINE, ".venv/bin/python"), ["-c", EDIT, JSON.stringify(a)], { cwd: ENGINE });
/** Question `n` of a copy removed by `by`, as another person (or an earlier click with no answer) would have. */
export const removeAs = (by: string, qr: string, n: number) => void engineEdits({ by, qr, n, qrs: [] });
/** The change that made `qr` made on these copies by `by`. */
export const applyAs = (by: string, qr: string, qrs: string[]) => void engineEdits({ by, qr, n: 0, qrs });

/** → each child's code, by name; the names are the roll order. */
export async function papers(sql: postgres.Sql, section: string, names: string[], how: { kind?: string; way?: string; ask?: typeof ASK } = {}): Promise<Record<string, string>> {
  const kids = await aClass(sql, section, "G3", names);
  const a = { section, children: names.map((n) => kids[n]), week: WEEK, kind: "practice", way: "same", ask: ASK, ...how };
  const out = execFileSync(path.join(ENGINE, ".venv/bin/python"), ["-c", MAKE, JSON.stringify(a)], { cwd: ENGINE }).toString();
  const qrs = JSON.parse(out.trim().split("\n").pop()!) as string[];
  return Object.fromEntries(names.map((n, i) => [n, qrs[i]]));
}

export async function forgetPapers(sql: postgres.Sql, section: string): Promise<void> {
  await sql`delete from item_exposure where child_id in (select child_id from sheet_instance where section = ${section})`;
  await sql`delete from flow_run r where flow in ('printed', 'given') and exists (select 1 from sheet_instance si where si.section = ${section} and r.request -> 'qrs' ? si.qr_code)`;
  await sql`update sheet_instance set replaced_by = null where section = ${section}`;
  const gone = await sql<{ t: string }[]>`delete from sheet_instance where section = ${section} returning sheet_template_id as t`;
  await sql`delete from sheet_template where source = 'focus' and id = any(${gone.map((g) => g.t)}::uuid[])`;
}

/** The address of the assessment a code is a copy of, as the site names it, and of the copy. */
export async function whereIs(sql: postgres.Sql, qr: string): Promise<{ list: string; paper: string }> {
  const [r] = await sql<{ kind: string; section: string; areas: string; roll: string }[]>`
    select si.kind, si.section, (si.key -> 'areas')::text as areas, c.roll_no as roll
    from sheet_instance si join child_now c on c.id = si.child_id where si.qr_code = ${qr}`;
  const list = assessmentHref([r.kind, r.section, WEEK, r.kind === "focus" ? "" : `areas:${r.areas}`].join("~"));
  return { list, paper: `${list}/${r.roll}` };
}

/** Each child's copy that is not put away, by roll: its code, whether it is approved and how many questions it holds. */
export async function now(sql: postgres.Sql, section: string) {
  const rows = await sql<{ roll: string; qr: string; status: string; by: string | null; n: number }[]>`
    select c.roll_no as roll, si.qr_code as qr, si.print_status as status, si.approved_by as by, cardinality(t.item_ids) as n
    from sheet_instance si join child_now c on c.id = si.child_id join sheet_template t on t.id = si.sheet_template_id
    where si.section = ${section} and si.print_status <> 'void' order by roll_order(c.roll_no)`;
  return Object.fromEntries(rows.map((r) => [r.roll, r]));
}

/** How many edits the one history log holds for this class's copies. */
export const edits = async (sql: postgres.Sql, section: string) =>
  (await sql<{ n: number }[]>`
    select count(*)::int as n from change_log where table_name = 'sheet_instance' and op = 'edit_paper'
      and row_id in (select qr_code from sheet_instance where section = ${section})`)[0].n;

/** Its print was opened, as the print PDF being fetched says it. */
export const printOpened = (sql: postgres.Sql, qr: string) =>
  sql`insert into flow_run (tenant_id, flow, trigger, status, finished_at, request) select id, 'printed', 'e2e', 'ok', now(), ${sql.json({ qrs: [qr], by: "e2e" })} from tenant limit 1`;
export const approve = (sql: postgres.Sql, qr: string) =>
  sql`update sheet_instance set print_status = 'printed', printed_at = now(), approved_by = 'e2e', approved_at = now() where qr_code = ${qr}`;

