/**
 * U165 — the rest of the website's counts leave out an answer whose question is left out of the marks (ADR 0168, S22 R9; ticket 1191, found
 * by the review of ticket 1184). Nimish, 7 Dec 2026: "there should be an option also for a question to be not considered in the final marking".
 * A box left out holds nothing and waits for no one: a paper signed off around one is not on What needs doing; a child's waiting answers, on
 * the children's roll, a skill's page and the child's own list, skip it; Today's and Read a scan's waiting counts skip it; a paper whose every
 * answer is left out is not "signed off" by nobody; and the paper's spot-check never falls on one.
 *
 * Each test has a class of its own (tests/left-out-rows.ts: the worksheet U165-L, four sums and a lattice of five boxes, 5a to 5e) and leaves
 * its own boxes out for that class's assessment, so each runs alone. Marks per copy: the four sums, then 5a to 5e; H is held for a person.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import type { Session } from "../lib/auth";
import { tasksFor } from "../lib/queries-todo";
import { skillChildren } from "../lib/queries-results";
import { childrenOnRoll, pendingResults } from "../lib/queries";
import { queueByWeek } from "../lib/queries-today";
import { lastScans } from "../lib/queries-scans";
import { paperList } from "../lib/queries-papers";
import { checkQueue } from "../lib/queries-read";
import { aReadPaper } from "./rows";
import { TEST_STAFF } from "./global-setup";
import { BOXES, COORDINATOR, FOUR, ME, aLatticeClass, keyOf, word, type Copy, type Lattice } from "./left-out-rows";

// Each test writes its own class's rows and reads only them: they run apart, so each says what it found.
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

const CODE = "U165-L";
const ASKER: Session = { ...COORDINATOR, email: ME, name: TEST_STAFF.name, devBypass: false };
const scope = (section: string) => ({ classes: [section], note: null });
const signOff = (c: Copy) => sql`select confirm_results(${c.child}::uuid, ${ME}, ${c.capture}::uuid)`;
/** A copy with one answer only, to the lattice's first box (5a), read right: a paper all of whose answers one word can leave out. */
const only5a = async (L: Lattice, who: string, qr: string): Promise<Copy> => ({
  ...(await aReadPaper(sql, { qr, child: L.kids[who], template: L.template, items: [L.items[4]], reads: [{ status: "correct", key: true }] })),
  child: L.kids[who],
});

test("a paper signed off around a left-out box that still waits is not on What needs doing: nothing on it is left to sign off", async () => {
  test.setTimeout(120_000);
  const SECTION = "U165-TODO";
  const L = await aLatticeClass(sql, SECTION, CODE, ["Dev"]);
  // 5a was read as blank and held for a person; signing off settles the rest and leaves 5a a candidate
  const dev = await L.copy("Dev", "CSU165D1", ["R", "R", "R", "R", "H", "R", "R", "R", "R"]);
  await signOff(dev);
  await word(sql, await keyOf(SECTION), L.items[4], FOUR);
  const { rows } = await paperList({ class: SECTION }, ME, COORDINATOR, "roll");
  expect(rows.find((p) => p.id === dev.sheet)).toMatchObject({ stage: "signed off", waiting: 0 });
  // the papers-with-candidates count (lib/queries-todo.ts) asks no one to sign it off again
  const tasks = await tasksFor(ASKER);
  expect(tasks.filter((t) => t.id === `signoff:${dev.sheet}`).map((t) => t.many)).toEqual([]);
});

test("a child's waiting answers skip a left-out one: the roll, a skill's page and the child's own list count only what counts", async () => {
  test.setTimeout(120_000);
  const SECTION = "U165-KIDS";
  const L = await aLatticeClass(sql, SECTION, CODE, ["Esha", "Fen"]);
  // Esha: nothing signed off; sum 2 held for a person (it counts), 5a and 5b held too (left out). 9 answers waiting, 4 left out: 5.
  const esha = await L.copy("Esha", "CSU165E1", ["R", "H", "R", "R", "H", "H", "R", "R", "R"]);
  // Fen: signed off around 5a, held and left out: nothing of hers waits
  const fen = await L.copy("Fen", "CSU165F2", ["R", "R", "R", "R", "H", "R", "R", "R", "R"]);
  await signOff(fen);
  await word(sql, await keyOf(SECTION), L.items[4], FOUR);

  // the children's roll (lib/queries.ts, childRows)
  const roll = await childrenOnRoll(ME, scope(SECTION));
  const pendingOf = (c: Copy) => roll.find((r) => r.id === c.child)?.n_pending;
  expect({ esha: pendingOf(esha), fen: pendingOf(fen) }).toEqual({ esha: 5, fen: 0 });

  // the child's own list of answers to check (lib/queries.ts, pendingResults)
  const listed = async (c: Copy) => (await pendingResults(c.child, COORDINATOR)).map((r) => r.id).sort();
  expect(await listed(esha)).toEqual([...esha.results.slice(0, 4), esha.results[8]].sort());
  expect(await listed(fen)).toEqual([]);

  // a skill's page of the class (lib/queries-results.ts, skillChildren): each child's waiting
  const [{ skill }] = await sql<{ skill: string }[]>`select coalesce(skill_codes[1], skill_set_code, '') as skill from item where id = ${L.items[0]}`;
  const { rows } = await skillChildren(SECTION, skill, { ...COORDINATOR, email: ME }, 1, 50);
  const waitingOf = (c: Copy) => rows.find((r) => r.id === c.child)?.waiting;
  expect({ esha: waitingOf(esha), fen: waitingOf(fen) }).toEqual({ esha: 5, fen: 0 });
});

test("Today's and Read a scan's waiting counts skip a left-out answer that waits: one answer waits, not four", async () => {
  test.setTimeout(120_000);
  const SECTION = "U165-WAIT";
  const L = await aLatticeClass(sql, SECTION, CODE, ["Gul", "Hari"]);
  // Gul: sum 2 waits (it counts), 5a and 5b wait (left out). Hari: signed off around 5a, which waits (left out).
  const gul = await L.copy("Gul", "CSU165G1", ["R", "H", "R", "R", "H", "H", "R", "R", "R"]);
  const hari = await L.copy("Hari", "CSU165H2", ["R", "R", "R", "R", "H", "R", "R", "R", "R"]);
  await signOff(hari);
  await word(sql, await keyOf(SECTION), L.items[4], FOUR);

  // Today: the answers read each week by where they stand, in the class (lib/queries-today.ts, queueByWeek)
  const weeks = await queueByWeek(scope(SECTION));
  expect(weeks.reduce((n, w) => n + w.waiting, 0)).toBe(1);

  // Read a scan: the file the two copies were read from, as the engine keeps its run (lib/queries-scans.ts, lastScans)
  const FILE = `U165 scan ${Date.now()}.pdf`;
  const [t] = await sql<{ id: string }[]>`select id from tenant limit 1`;
  const copies = [gul, hari].map((c, i) => ({ copy: i + 1, pages: [i + 1], code: `CSU165${"GH"[i]}${i + 1}`, child_id: c.child, answers: 9, capture_id: c.capture }));
  const [{ id: run }] = await sql<{ id: string }[]>`
    insert into flow_run (tenant_id, flow, trigger, status, finished_at, result)
    values (${t.id}, 'read-scan', ${`${ME}: ${FILE}`}, 'ok', now(), ${sql.json({ file: FILE, pages: 2, copies })}) returning id`;
  try {
    const scan = (await lastScans(ASKER, 50)).find((s) => s.id === run);
    expect(scan).toMatchObject({ file: FILE, copies: 2, waiting: 1 });
  } finally {
    await sql`delete from flow_run where id = ${run}::uuid`;
  }
});

test("a paper whose every answer is left out is not signed off by nobody: it stays scanned", async () => {
  test.setTimeout(120_000);
  const SECTION = "U165-STAGE";
  const L = await aLatticeClass(sql, SECTION, CODE, ["Ida"]);
  const ida = await only5a(L, "Ida", "CSU165I1");
  await word(sql, await keyOf(SECTION), L.items[4], ["s1"]);
  const { rows } = await paperList({ class: SECTION }, ME, COORDINATOR, "roll");
  expect(rows.find((p) => p.id === ida.sheet)).toMatchObject({ answers: 1, left_out: 1, waiting: 0, stage: "scanned" });
});

test("the paper's spot-check never falls on a left-out answer", async () => {
  test.setTimeout(120_000);
  const SECTION = "U165-SPOT";
  const L = await aLatticeClass(sql, SECTION, CODE, ["Jai", "Kiran"]);
  // Jai: one answer, 5a, read right and settled by the engine alone: the only answer a spot-check could fall on, and it is left out
  const jai = await only5a(L, "Jai", "CSU165J1");
  // Kiran: the four sums wait for a person; the lattice's five boxes are read right, and every one is left out
  const kiran = await L.copy("Kiran", "CSU165K2", ["H", "H", "H", "H", "R", "R", "R", "R", "R"]);
  await word(sql, await keyOf(SECTION), L.items[4], BOXES);

  const queue = await checkQueue(COORDINATOR);
  const of = (c: Copy) => queue.filter((q) => q.paper_id === c.sheet);
  // Jai's paper has nothing to check; Kiran's has its four sums, and no spot-check
  expect(of(jai)).toEqual([]);
  expect(of(kiran).map((q) => ({ id: q.id, spot: q.spot })).sort((a, b) => a.id.localeCompare(b.id))).toEqual(
    kiran.results.slice(0, 4).map((id) => ({ id, spot: false })).sort((a, b) => a.id.localeCompare(b.id)),
  );
  // and no spot-check anywhere falls on an answer left out of its assessment's marks
  const out = await sql<{ id: string }[]>`select item_result_id::text as id from answer_left_out`;
  const left = new Set(out.map((r) => r.id));
  expect(queue.filter((q) => q.spot && left.has(q.id)).map((q) => q.paper_id)).toEqual([]);
});
