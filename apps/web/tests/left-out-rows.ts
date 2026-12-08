/**
 * What the specs of a question left out of an assessment's marks share (ADR 0168; u163 and its hidden twin): a class's worksheet of four sums
 * and one lattice question (question 5, its four boxes 5a to 5d and its answer 5e, the box with rid `ans`), each child's copy read box by box,
 * and the educator's word that leaves boxes out, written exactly as the engine writes it (ticket 9a): one `change_log` row per box, table
 * `assessment`, op `leave_out` (or `put_back`), row_id the assessment's key as the website builds it. No spec here leans on the engine's write.
 */
import type postgres from "postgres";
import { aClass, aReadPaper, aWorksheet, type Read } from "./rows";
import { TEST_STAFF } from "./global-setup";
import { paperList } from "../lib/queries-papers";
import { assessmentKey } from "../app/(app)/children/assessments/assessment-key";

type Sql = ReturnType<typeof postgres>;
export const ME = TEST_STAFF.email;
export const COORDINATOR = { role: "coordinator", classes: [], subjects: [], id: undefined };
export const WORDS = "The format confused the children";
/** The lattice's boxes in the order they print: 5a to 5d, then its answer 5e. */
export const BOXES = ["s1", "s2", "s3", "s4", "ans"];
export const FOUR = BOXES.slice(0, 4);
/** Two named mistakes: one only on boxes left out, one on a sum that counts. */
export const ON_LEFT_OUT = "M_NOCARRY";
export const ON_A_SUM = "M_WRONG_OP";
const SUMS = ["46 + 38", "57 + 28", "68 + 27", "59 + 24"];

/** One box as the reader and a person left it: R right, B blank (a person said so), W wrong (a person said so, with a named mistake: `W:<code>`),
 *  H held for a person (read as blank, not yet said). Nine marks a copy: the four sums, then 5a to 5e. */
export type Mark = "R" | "B" | "W" | `W:${string}` | "H";

export type Copy = { sheet: string; capture: string; results: string[]; child: string };
export type Lattice = { section: string; template: string; items: string[]; kids: Record<string, string>; copy: (who: string, qr: string, marks: Mark[]) => Promise<Copy> };

const readOf = (m: Mark): Read =>
  m === "R" ? { status: "correct", key: true }
  : m === "B" ? { status: "blank", checkedBy: "left-out-rows.ts" }
  : m === "H" ? { status: "needs_teacher", why: "read as blank; a person checks every blank before it counts" }
  : { status: "wrong", read: "9", checkedBy: "left-out-rows.ts" };

/** A class of the spec's own and its worksheet, question 5 a lattice of five boxes (made once and kept). → a way to read each child's copy. */
export async function aLatticeClass(sql: Sql, section: string, code: string, names: string[]): Promise<Lattice> {
  const kids = await aClass(sql, section, "G2", names);
  const day = new Date().toISOString().slice(0, 10); // this week's: the week note counts this week's mistakes
  const w = await aWorksheet(sql, {
    code, title: `${code} paper`, date: day, band: "G2", week: `${code}-WEEK`,
    items: [...SUMS.map((expr, i) => ({ n: i + 1, page: 1, expr, question: expr })), { n: 5, page: 1, expr: "35 + 47", question: "Multiply into the lattice, then add along the diagonals." }],
  });
  // question 5 is a lattice: four boxes and its answer, one kind of question (`item.template`)
  await sql`update item set template = 'LATTICE',
              responses = ${sql.json(BOXES.map((rid, i) => ({ rid, answer: rid === "ans" ? "82" : String(i + 2), misconceptions: {} })))}
            where id = ${w.items[4]} and template <> 'LATTICE'`;
  const copy = async (who: string, qr: string, marks: Mark[]): Promise<Copy> => {
    const made = await aReadPaper(sql, { qr, child: kids[who], template: w.template, items: w.items, reads: marks.slice(0, 5).map(readOf) });
    const [{ tenant_id }] = await sql<{ tenant_id: string }[]>`select tenant_id from capture where id = ${made.capture}`;
    // the lattice's other boxes, each an answer of its own on question 5
    for (const [i, rid] of BOXES.slice(1).entries()) {
      const r = readOf(marks[5 + i]);
      const read = r.key ? (rid === "ans" ? "82" : String(i + 3)) : (r.read ?? "");
      const raw = JSON.stringify({ child_answer: read, answer_state: read ? "written" : "blank", confidence: 95, why: r.why ?? "" });
      const [{ id }] = await sql<{ id: string }[]>`
        insert into item_result (tenant_id, capture_id, item_id, rid, raw_read, status)
        values (${tenant_id}, ${made.capture}, ${w.items[4]}, ${rid}, ${raw}, ${r.status}) returning id`;
      if (r.checkedBy) {
        await sql`insert into read_correction (tenant_id, child_id, capture_id, item_result_id, model_read, human_read, by)
                  values (${tenant_id}, ${kids[who]}, ${made.capture}, ${id}, ${read}, ${read}, ${r.checkedBy})`;
      }
      made.results.push(id);
    }
    for (const [i, m] of marks.entries()) {
      if (m.startsWith("W:")) await sql`update item_result set misconception_codes = ${[m.slice(2)]}::text[] where id = ${made.results[i]}`;
    }
    return { ...made, child: kids[who] };
  };
  return { section, template: w.template, items: w.items, kids, copy };
}

/** The assessment a class's copies are, by the key the website builds from its papers list (`assessmentKey` of a `paperList` row). */
export async function keyOf(section: string): Promise<string> {
  const { rows } = await paperList({ class: section }, ME, COORDINATOR);
  const keys = [...new Set(rows.map((p) => assessmentKey({ kind: p.kind, section: p.section, week: p.week, set: p.set })))];
  if (keys.length !== 1) throw new Error(`${section}: one assessment expected, found ${keys.join(", ")}`);
  return keys[0];
}

/** The educator's word on boxes of question 5, for the whole assessment: one row per box, as the engine writes it. A leave-out is written only
 *  where the newest word on that box is not already one (a test run again finds it standing). */
export async function word(sql: Sql, key: string, item_id: string, rids: string[], op: "leave_out" | "put_back" = "leave_out"): Promise<void> {
  const [{ tenant_id, staff_id }] = await sql<{ tenant_id: string; staff_id: string }[]>`
    select tenant_id, (select staff_id from pii.staff where email = ${ME}) as staff_id from item where id = ${item_id}`;
  for (const rid of rids) {
    const label = `5${String.fromCharCode(97 + BOXES.indexOf(rid))}`;
    const after = { slot: "5", rid, template: "LATTICE", label, why: "format", item_id };
    await sql`
      insert into change_log (tenant_id, table_name, row_id, op, after, staff_id, origin, reason)
      select ${tenant_id}::uuid, 'assessment', ${key}::text, ${op}::text, ${sql.json(after)}::jsonb, ${staff_id}::uuid, ${ME}::text, ${op === "leave_out" ? WORDS : "Put back"}
      where (${op}::text = 'leave_out') <> exists (select 1 from question_left_out q where q.assessment_key = ${key} and q.slot = '5' and q.rid = ${rid})`;
  }
}

/** The answers of a copy that are signed off, and the evidence written for each, in the copy's order. */
export const standing = async (sql: Sql, c: Copy) =>
  sql<{ id: string; state: string; evidence: number }[]>`
    select r.id, r.state, (select count(*)::int from evidence_event e where e.item_result_id = r.id) as evidence
    from item_result r where r.id = any(${c.results}::uuid[]) order by array_position(${c.results}::uuid[], r.id)`;
