/**
 * U31 — topics are operations, and a class is taught skill by skill (goals/t1-topics-are-operations.yaml, ADR 0076).
 * Nimish, 2026-10-15, on live's Children page: "You are putting estimation word problems as a potential topic. How can
 * that be a topic? These are types of problems. The topics are core addition, subtraction, multiplication, division,
 * and factors."
 *
 * Curriculum holds six topics, by operation, and no kind of question among them. Inside a taught class, each skill of
 * a topic has its own switch: a class can be taught Multiplication and not yet its columns. No chip on Children or
 * Assessments names a kind of question, or a topic with nothing taught that a class's children can be given.
 *
 * One Grade 3 class of the test's own (tests/rows.ts); every word said of it is taken away after.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { TEST_STAFF } from "./global-setup";
import { aClass } from "./rows";
import { panel, workAt } from "./today-work";
import { isoWeek } from "../lib/week";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const CLASS = "U31-CLASS";
// the six by operation, then shapes and time, which came with the geometry and G1 banks (ADR 0244, ADR 0245): each a strand, not a kind of question
const SIX = ["Addition & subtraction", "Multiplication", "Division", "Multiples & factors", "Number sense", "Data handling", "Shapes & space", "Time & measurement"];
// what the topics were before (live's chips on 2026-10-15): each a kind of question or a slice of one operation
const KINDS = [
  "Estimation",
  "Word problems",
  "Number sense & strategies",
  "Reasoning",
  "Multiplication models",
  "Multiplication facts and place value",
  "Multiplication in columns",
  "Estimating products and quotients",
  "Stories with × and ÷",
  "Equations with × and ÷",
];

/** Two papers of the class's own, an addition one and a division one, so its grade has a choice of topics whatever other specs left behind. */
const PAPERS = [["U31ADD001", "ADD.3D2D"], ["U31DIV001", "DIV.FACTS"]] as const;
async function twoTopics(): Promise<void> {
  const kids = await aClass(sql, CLASS, "G3", ["Ruhi", "Sam"]);
  for (const [qr, skill] of PAPERS)
    await sql`
      insert into sheet_instance (tenant_id, qr_code, sheet_template_id, child_id, week, section, kind, print_status, approved_by, approved_at)
      select tenant_id, ${qr}, id, ${kids.Ruhi}, to_date(${isoWeek()}, 'IYYY-"W"IW'), ${CLASS}, 'assessment', 'printed', 'u31', now()
      from sheet_template where source = 'library' and retired_at is null and band = 'G3' and skill_set_code = ${skill} order by code limit 1`;
}

test.afterAll(async () => {
  await sql`delete from sheet_instance where qr_code in ${sql(PAPERS.map(([qr]) => qr))}`;
  await sql`update school_class set taught = '{}' where label = ${CLASS}`;
  await sql.end();
});

test("curriculum lists the six topics, and a class is taught a topic from its row, every skill in it", async ({ page }) => {
  await aClass(sql, CLASS, "G3", ["Ruhi", "Sam"]);
  const topics = (await sql<{ name: string }[]>`select name from topic where subject_code = 'NUM' order by ord`).map((t) => t.name);
  expect(topics, "the maths has its topics by strand").toEqual(SIX);
  const said = (skill: string) =>
    sql<{ t: boolean }[]>`select skill_taught_in(tenant_id, ${skill}, ${CLASS}) as t from skill where code = ${skill}`;
  expect((await said("MUL.2D1D"))[0].t, "column multiplication waits for an educator's word").toBe(false);
  try {
    // equal groups, Grade 1's, is taught by the school: so Multiplication is taught in the class, with one skill of it.
    // A skill is said taught for one class from its own row on Curriculum (tests/u40), the topic from its row on What needs doing.
    // The class is made not taught first, as a person's word once was (the page has no button to undo it).
    await sql`select say_taught(t.tenant_id, ${CLASS}, 'MUL', null, false, 'U31 test') from topic t where t.code = 'MUL'`;
    const left = await sql<{ n: number }[]>`
      select count(*)::int as n from skill s
      where s.topic_code = 'MUL' and skill_taught_in(s.tenant_id, s.code, ${CLASS})`;
    expect(left[0].n, "not one multiplication skill is taught in the class now").toBe(0);
    await page.goto(workAt("taught", `&subject=NUM&class=${CLASS}`));
    const again = panel(page).locator('tr[data-kind=taught][data-shows="Multiplication"]');
    if (await again.getByLabel("Class taught Multiplication").count()) await again.getByLabel("Class taught Multiplication").selectOption(CLASS);
    await again.getByRole("button", { name: "Mark as taught" }).click();
    await expect(page.getByRole("main")).toContainText(`Multiplication is taught in ${CLASS} now`);
    expect((await said("MUL.2D1D"))[0].t, "every skill of the topic, the columns too").toBe(true);
    const [who] = await sql<{ taught_by: string }[]>`
      select taught_by from (select sc.tenant_id, sc.label as section, w.key as skill_set_code, (w.value ->> 'taught')::boolean as taught, w.value ->> 'by' as taught_by from school_class sc cross join jsonb_each(sc.taught) w) class_skill where section = ${CLASS} and skill_set_code = 'MUL.2D1D'`;
    expect(who.taught_by, "in the name of who said it").toBe(TEST_STAFF.name);
  } finally {
    await sql`update school_class set taught = '{}' where label = ${CLASS}`;
  }
});

test("no chip names a kind of question, or a topic with nothing taught at the class's grade", async ({ page }) => {
  // Children has none any more (goals/ux10-declutter.yaml); Assessments has the topics as tags with counts over its one table (Nimish,
  // 10 Dec 2026), each the topic of papers made from what is taught, so a tag is one of the six or "No topic yet", never a kind of question
  await twoTopics();
  const grades = await sql<{ band: string }[]>`select distinct band from sheet_template where band in ('G1','G2','G3','G4') order by band`;
  let seen = 0;
  for (const { band } of grades) {
    await page.goto(`/children/assessments?grade=${band}&status=all`);
    await expect(page.getByRole("group", { name: "Stage" })).toBeVisible(); // the page streams: its tags are read once they are there
    const tags = page.getByRole("group", { name: "Topic" }).getByRole("link");
    const names = (await tags.allInnerTexts()).map((n) => n.replace(/\s*[\d,]+$/, "").trim()).filter((n) => n !== "Every topic" && n !== "No topic yet");
    seen += names.length;
    for (const n of names) for (const part of n.split(" · ")) {
      expect(SIX, `${band}: a topic that is not one of the maths topics`).toContain(part);
      expect(KINDS, `${band}: a kind of question as a topic`).not.toContain(part);
    }
  }
  expect(seen, "some grade has papers on two topics or more").toBeGreaterThan(0);
});
