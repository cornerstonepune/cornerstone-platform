/**
 * U199 — Check answers asks who may see a paper once per paper, not once per answer (reliability, 9 Dec 2026).
 *
 * The queue (`checkQueue`, lib/queries-read.ts) is behind the menu's count, What needs doing and Assessments, so every page
 * an educator opens runs it. It asked `staff_sees_sheet` of every waiting answer: for anyone but a coordinator that is a
 * scan lookup, a paper lookup and an enrolment lookup per answer, 4 to 10 seconds a page on CI's database. It now asks it
 * once per paper with an answer waiting. The rule did not change, so this holds the answer to the rule: an educator's
 * queue is the coordinator's, cut to her class's papers, in the same order; another class's papers are not in it.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { checkQueue } from "../lib/queries-read";
import { COORDINATOR, aLatticeClass } from "./left-out-rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
test.afterAll(async () => sql.end());

test("an educator's Check answers is the coordinator's cut to her class, asked once per paper", async () => {
  test.setTimeout(120_000);
  const A = await aLatticeClass(sql, "U199-A", "U199-Q", ["Ira", "Jai"]);
  const B = await aLatticeClass(sql, "U199-B", "U199-Q", ["Kim"]);
  // answers held for a person on every copy: H waits, R does not
  const ira = await A.copy("Ira", "CSU199A1", ["H", "H", "R", "R", "H", "R", "R", "R", "R"]);
  const jai = await A.copy("Jai", "CSU199A2", ["R", "H", "R", "R", "R", "R", "R", "R", "R"]);
  const kim = await B.copy("Kim", "CSU199B1", ["H", "R", "R", "R", "R", "R", "R", "R", "R"]);

  const educator = { role: "educator", classes: ["U199-A"], subjects: [], id: undefined };
  const all = await checkQueue(COORDINATOR);
  const mine = await checkQueue(educator);

  const ours = new Set([ira.sheet, jai.sheet]);
  expect(mine.filter((e) => !e.spot).map((e) => e.paper_id).sort()).toEqual([ira.sheet, ira.sheet, ira.sheet, jai.sheet].sort());
  expect(mine.map((e) => e.paper_id)).not.toContain(kim.sheet);
  expect(all.map((e) => e.paper_id)).toContain(kim.sheet);
  // the same entries, in the same order, as the coordinator's list cut to the class's papers
  expect(mine.map((e) => e.id)).toEqual(all.filter((e) => ours.has(e.paper_id)).map((e) => e.id));
});
