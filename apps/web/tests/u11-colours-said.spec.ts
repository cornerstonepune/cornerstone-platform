/**
 * U11 — the colours said, and a check for grey (goals/u11-colours-said.yaml).
 *
 * Nimish, 2026-09-30: "The clarity of what each of the colors means has not been very clearly mentioned. How do we
 * classify students across different tiers?" and "for areas where we don't have sufficient data points … (which is in
 * gray), we should have a clear recommendation around the next set of assessments".
 *
 * The class is the test's own, three Grade 2 children made once and kept: Asha has 2-digit + 2-digit right six times
 * (green); Bina has it right once (grey: too few answers); Chetan has not answered it, and takes the smaller digit
 * from the larger on 2-digit − 2-digit again and again (red); Dev has one word problem about money right, which is
 * evidence for two skills, word problems and money, on the one rung.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { aChildIn, daysAgo } from "./rows";
import { voiceSwitch } from "./k2-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const SECTION = "U11-TEST";

type Answer = [skill: string, rung: string, right: boolean, mistakes: string[]];
const CHILDREN: { roll: string; name: string; answers: Answer[] }[] = [
  { roll: "1", name: "Asha", answers: Array<Answer>(6).fill(["NUM.OPS.01", "R22", true, []]) },
  { roll: "2", name: "Bina", answers: [["NUM.OPS.01", "R22", true, []]] },
  {
    roll: "3",
    name: "Chetan",
    answers: [
      ...Array<Answer>(2).fill(["NUM.OPS.02", "R24", false, ["M_SMALL_FROM_LARGE"]]),
      ["NUM.OPS.02", "R24", false, []],
    ],
  },
  {
    roll: "4",
    name: "Dev",
    answers: [
      ["NUM.PRB.02", "R8", true, []],
      ["NUM.MEAS.04", "R8", true, []],
    ],
  },
];

const ids: Record<string, string> = {};
/** The class against its topics: the Matrix tab of the class picture (UI-3i), with a topic opened when one is named. */
const matrix = async (topic?: string) => {
  const [{ id }] = await sql<{ id: string }[]>`select id from school_class where label = ${SECTION} limit 1`;
  return `/children/${id}?view=matrix${topic ? `&topic=${topic}` : ""}`;
};
test.beforeAll(async () => {
  // the class picture, whose Matrix and By topic tabs hold the class's colours, is behind the educator switch (UI-3b)
  await voiceSwitch(sql, true);
  const [{ id: tenant }] = await sql<{ id: string }[]>`select id from tenant limit 1`;
  for (const c of CHILDREN) {
    const [had] = await sql<{ id: string }[]>`select id from child_now where section = ${SECTION} and roll_no = ${c.roll}`;
    if (had) {
      ids[c.name] = had.id;
      continue;
    }
    const [{ id }] = [{ id: await aChildIn(sql, SECTION, "G2", c.roll) }];
    await sql`insert into pii.child (tenant_id, child_id, first_name) values (${tenant}, ${id}, ${c.name})`;
    const of = c.answers.map(([skill, rung]) => `${skill}|${rung}`);
    for (const [i, [skill, rung, right, mistakes]] of c.answers.entries()) {
      await sql`
        insert into evidence_event (tenant_id, child_id, skill_code, rung_code, correct, misconception_codes, channel,
                                    observed_at, confirmed_by)
        values (${tenant}, ${id}, ${skill}, ${rung}, ${right}, ${mistakes}, 'item',
                now() - make_interval(days => ${daysAgo(of, i)}), 'e2e')`;
    }
    await sql`select rebuild_child_skill_state(${id}::uuid)`;
    ids[c.name] = id;
  }
});
test.afterAll(async () => sql.end());

/** The rows the graph decides a colour by, and the check size the pages derive from them. */
async function rules() {
  const [r] = await sql<{ min_events: number; min_days: number; window: number; repeat_min: number; recheck: number; promote: number; demote: number; g2: string }[]>`
    select (select value::numeric from config where key = 'state.min_events')::float as min_events,
           (select value::numeric from config where key = 'state.min_days')::float as min_days,
           (select value::numeric from config where key = 'state.window_answers')::float as window,
           (select value::numeric from config where key = 'state.repeat_min')::float as repeat_min,
           (select value::numeric from config where key = 'state.recheck_days')::float as recheck,
           (select value::numeric from config where key = 'next_sheet.promote_at')::float as promote,
           (select value::numeric from config where key = 'next_sheet.demote_below')::float as demote,
           (select value ->> 'G2' from config where key = 'prescribe.band_default') as g2`;
  return { ...r, check: Math.max(r.min_events, Math.round(1 / (1 - r.promote))) };
}

test("each colour is said in the rule's own numbers, wherever colours show", async ({ page }) => {
  const r = await rules();
  const pc = (x: number) => `${Math.round(x * 100)}%`;
  const [{ id: classId }] = await sql<{ id: string }[]>`select id from school_class where label = ${SECTION} limit 1`;
  const byTopic = `/children/${classId}?view=topic`;
  for (const path of [await matrix(), byTopic, `/growth/${ids.Bina}?tab=checks`]) {
    await page.goto(path);
    // a class's results by topic put the key behind "Details" (goals/ux10-declutter.yaml)
    if (path === byTopic) await page.getByText("Details", { exact: true }).click();
    // each page folds the key to one line (goals/ux3-children-grouped.yaml, ux4-class-and-child.yaml): opened, it is
    // the whole key
    await page.locator("details[data-colour-key] summary").click();
    const key = page.getByRole("region", { name: "What the colours mean" });
    await expect(key.locator("tbody tr")).toHaveCount(4);
    await expect(key.locator('tr[data-rag="red"]')).toContainText(`The same mistake in ${r.repeat_min} or more of the latest ${r.window} answers, or under ${pc(r.demote)} right.`);
    await expect(key.locator('tr[data-rag="amber"]')).toContainText(`${pc(r.demote)} up to ${pc(r.promote)} right`);
    await expect(key.locator('tr[data-rag="amber"]')).toContainText(`on fewer than ${r.min_days} days so far, or not yet held again ${r.recheck} days later`);
    await expect(key.locator('tr[data-rag="green"]')).toContainText(`across ${r.min_days} days or more, and held again on a paper ${r.recheck} days or more later`);
    await expect(key.locator('tr[data-rag="grey"]')).toContainText(`Fewer than ${r.min_events} checked answers`);
    await expect(key.locator('tr[data-rag="grey"]')).toContainText(`A ${r.check}-question check places the child.`);
  }
  // and the grid's own colours are the ones the key says, the class's addition and subtraction opened: Asha green, Bina
  // grey, Chetan red
  await page.goto(await matrix("ADDSUB"));
  const cell = (who: string, col: string) => page.locator(`tr[data-child="${ids[who]}"] td[data-col="${col}"]`);
  await expect(cell("Asha", "NUM.OPS.01|R22")).toHaveAttribute("data-rag", "green");
  await expect(cell("Bina", "NUM.OPS.01|R22")).toHaveAttribute("data-rag", "grey");
  await expect(cell("Chetan", "NUM.OPS.02|R24")).toHaveAttribute("data-rag", "red");
});

test("a grey or empty skill has the check that would place the child, and one click opens it in the maker", async ({ page }) => {
  const r = await rules();
  await page.goto(await matrix());
  const checks = page.getByRole("region", { name: "Checks that would place them" });
  // 2-digit + 2-digit: Bina has one answer, Chetan none; Asha is green and is not in it
  const add = checks.locator('[data-check="ADD.2D2D"]');
  await expect(add).toContainText("Bina (1 answer)");
  await expect(add).toContainText("Chetan (none)");
  await expect(add).not.toContainText("Asha");
  await expect(add).toContainText(`${r.check} questions · ${r.g2}`);
  // 2-digit − 2-digit: Chetan is red on it, placed; Asha and Bina have no answers
  const sub = checks.locator('[data-check="SUB.2D2D"]');
  await expect(sub).toContainText("Asha (none)");
  await expect(sub).not.toContainText("Chetan");

  await add.getByRole("link", { name: "Make this check →" }).click();
  await expect(page).toHaveURL(/\/children\/assessments\?make=/);
  const plan = page.getByRole("table", { name: "Each child's paper" });
  await expect(plan.locator("tbody tr")).toHaveCount(3);
  await expect(plan.locator(`tr[data-child="${ids.Bina}"]`)).toContainText(`2-digit + 2-digit · ${r.g2} · ${r.check} questions`);
  await expect(plan.locator(`tr[data-child="${ids.Chetan}"]`)).toContainText(`2-digit + 2-digit · ${r.g2} · ${r.check} questions`);
  await expect(page.getByRole("radio", { name: /Class assessment/ })).toBeChecked();
  await expect(page.getByRole("button", { name: "Make 3 class assessment papers" })).toBeEnabled();

  // a child's own page: the same check, for them alone
  await page.goto(`/growth/${ids.Bina}?tab=checks`); // the child page's Next checks tab
  const hers = page.getByRole("region", { name: "Checks that would place Bina" });
  await expect(hers.locator('[data-check="ADD.2D2D"]')).toContainText("1 answer so far");
  const href = await hers.locator('[data-check="ADD.2D2D"]').getByRole("link").getAttribute("href");
  const q = new URL(href!, "http://x").searchParams;
  expect([q.getAll("c"), q.get("a"), q.get("kind"), q.get("way")]).toEqual([[ids.Bina], `ADD.2D2D~${r.g2}~${r.check}`, "assessment", "each"]);
});

test("a skill has one check, though its rung tests two skills, and a skill no child has answered has one for the class", async ({ page }) => {
  // code review, 2026-09-30 (goals/p0-the-maker-makes-what-it-shows.yaml): a rung that tests two skills gave its skill
  // two check rows, and a skill nobody in the class had answered had none at all
  const r = await rules();
  await page.goto(await matrix());
  const checks = page.getByRole("region", { name: "Checks that would place them" });
  const word = checks.locator('[data-check="WORD.1_2STEP"]');
  await expect(word).toHaveCount(1);
  await expect(word).toContainText("Dev (1 answer)");
  await expect(word).toContainText("Asha (none)");

  const [{ code, name }] = await sql<{ code: string; name: string }[]>`
    select ss.code, ss.name from skill ss
    join topic t on t.tenant_id = ss.tenant_id and t.code = ss.topic_code and ss.taught
    where ss.grade = 'G2' and ss.rung_code not in ('R8', 'R22', 'R24')
    order by t.ord, ss.ladder_order nulls last limit 1`;
  // a skill no child has answered is folded with the others like it (goals/ux4-class-and-child.yaml)
  await checks.locator("details[data-unanswered] > summary").click();
  const none = checks.locator(`[data-check="${code}"]`);
  await expect(none).toContainText(name);
  await expect(none).toContainText(`All ${CHILDREN.length}: none has answered it yet`);
  await expect(none).toContainText(`${r.check} questions`);
  const href = await none.getByRole("link").getAttribute("href");
  expect(new URL(href!, "http://x").searchParams.getAll("c").sort()).toEqual(Object.values(ids).sort());

  // the child's own page: one check, and a line for each skill, saying which (its topic opened: goals/res_results_by_topic.yaml)
  const [{ topic }] = await sql<{ topic: string }[]>`select topic_code as topic from skill where code = 'WORD.1_2STEP'`;
  // the checks are the child page's "Checks that would place" tab; the answers, the Learning tab with the topic open (UX batch B3)
  await page.goto(`/growth/${ids.Dev}?tab=checks`);
  const his = page.getByRole("region", { name: "Checks that would place Dev" });
  await expect(his.locator('[data-check="WORD.1_2STEP"]')).toHaveCount(1);
  await page.goto(`/growth/${ids.Dev}?topic=${topic}`);
  const lines = page.getByRole("region", { name: "What their answers show" }).locator('li[data-skill="WORD.1_2STEP"]');
  await expect(lines).toHaveCount(2);
  await expect(lines.filter({ hasText: "· Money" })).toHaveCount(1);
  await expect(lines.filter({ hasText: "· Word problems" })).toHaveCount(1);
});

test("no colour is the only sign: each swatch carries its mark", async ({ page }) => {
  // goals/p2-less-code.yaml: an eye that cannot tell red from green reads the mark inside
  await page.goto(await matrix("ADDSUB"));
  const swatch = (who: string, col: string) =>
    page.locator(`tr[data-child="${ids[who]}"] td[data-col="${col}"] [role="img"]`);
  await expect(swatch("Asha", "NUM.OPS.01|R22")).toHaveText("✓");
  await expect(swatch("Chetan", "NUM.OPS.02|R24")).toHaveText("!");
});
