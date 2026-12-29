/**
 * U13 (UI-13), Done when 5 — every route of the app is reached by clicking from the bar in at most three clicks. The route list is the
 * app's own (every page.tsx under app/); the walk follows the links each page really draws, starting from the bar: click one is a door,
 * click two a link on that page, click three a link on that one. A route no click reaches fails by name.
 */
import { expect, test } from "@playwright/test";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { SECTIONS, sectionOf } from "../lib/menu";
import { inventoryRows, sessionFor, SECTION, type Rows } from "./inventory-fixtures";

const APP = path.resolve(__dirname, "../app");

function routes(dir = APP, base = ""): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) {
      // the API is not a page; sign-in is the way in, not a destination of the bar; /parent is the parent console, its own site with its own
      // tabs (ADR 0190), never reached from the staff bar; /pay/<token> is a parent's pay link, opened from WhatsApp with no sign-in
      // (ADR 0227; tests/u226-pay-link.spec.ts opens it)
      if (f === "api" || f === "login" || ((f === "parent" || f === "pay") && dir === APP)) continue;
      const seg = f.startsWith("(") && f.endsWith(")") ? "" : `/${f}`;
      out.push(...routes(p, base + seg));
    } else if (f === "page.tsx") out.push(base || "/");
  }
  return out;
}
const pattern = (r: string) => new RegExp(`^${r.replace(/\[[^\]]+\]/g, "[^/]+")}$`);

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
let rows: Rows;
test.beforeAll(async () => {
  rows = await inventoryRows(sql);
});
test.afterAll(async () => {
  await sql.end();
});

/** Routes no click reaches in the test database, each with its reason. A route here still has to open (below); it is
 *  opened by an action's redirect, or by a link that exists only where rows the test database does not hold exist (a
 *  period in a timetable, a recorded note, a printed paper), or it is four clicks deep (a child's report). The screens
 *  that replace them (docs/frontend/screens.json) are each reached by the inventory test once built. */
// The founders' finance pages (ADR 0281-0288): Setup draws their card only for a person with the finance right (an owner), and
// every page under it is a tab of that part. The walk's tester is an owner only when an earlier spec in its shard made her one,
// so which of them the walk reaches varies by shard. Their own specs (u281 onwards) open them.
const OWNER_ONLY = "/setup/finance";

const NOT_BY_CLICK: Record<string, string> = {
  "/refused": "where an action sends a person it refused",
  "/children/parents": "Parents' tickets (SO-class-desk, ADR 0150), in the Children section by its address; My day's line linking it when a parent waits (drawing E1) is not built yet. tests/u162-parents-tickets.spec.ts opens it",
  "/staff/leave": "leave and cover (SO-leave, ADR 0167), in the My day section by its address; a link from My day comes after Nimish sees it. tests/u183-leave.spec.ts opens it",
  "/children/register": "the old address of the register: sends the browser on to /attendance (ADR 0190)",
  "/attendance": "Attendance (ADR 0190): today's register, the overview and every child's attendance, in the Teaching group. tests/u190-attendance.spec.ts opens it",
  "/fees/receipts": "Receipts (SO-receipt, ADR 0165), in the Money section by its address; the fee desk's link to it comes once the desk moves to /fees (#1104). tests/u180-receipts-office.spec.ts opens it",
  "/fees/receipts/print": "one receipt for printing, opened by the Print link of a receipt on /fees/receipts (tests/u180-receipts-office.spec.ts opens it)",
  "/money/pay": "its tab is drawn only for a person who may pay a claim (a founder); tests/u121-money-approve-pay.spec.ts opens it",
  "/children/assessments/[key]": "a link on an assessment's row, which needs an assessment of the class (tests/u73-assessments.spec.ts opens it with rows)",
  "/children/assessments/[key]/[roll]": "a child's copy on that assessment (tests/u73-assessments.spec.ts opens it with rows)",
  "/children/assessments/[key]/report": "an assessment's class report (ADR 0181), linked from the assessment's Results tab, which needs signed-off papers (tests/u184-assessment-report.spec.ts opens it with rows)",
  "/children/assessments/[key]/report/[roll]": "a child's report on an assessment, a row of the class report (tests/u184-assessment-report.spec.ts opens it)",
  "/children/assessments/[key]/report/print": "every child's report for printing, linked from the class report (tests/u184-assessment-report.spec.ts opens it)",
  "/make/[section]/week": "opened by the make form's choice of a class and a week",
  "/skill-sets/[code]/edit": "opened from a skill's own page (click four)",
  "/setup/activities/[code]": "a link of a period or of the materials list, which need a timetable's rows",
  "/setup/objectives/[code]": "a link of an activity, which needs a timetable's rows",
  "/setup/skills/[code]": "a link of an objective, which needs a timetable's rows",
  "/setup/skill-sets/[code]": "a skill's row on Curriculum or Skills to approve, past the rows a test database holds",
  "/period/[id]": "a link of a day of the timetable, which needs a timetable's rows",
  "/notes/[id]": "a card or a row of Notes, which needs a recorded note",
  "/timetable/delayed": "the \"Delayed lessons\" button over the timetable's grid, which is drawn only for a class with a live timetable (tests/u102-delayed-lessons.spec.ts opens it with rows)",
  "/growth/[id]": "a child's name on a class's page: the class list is click two, a class's page click three, so a child's page is click four. It only counted as reached while the static page /growth/reports (which matches the pattern /growth/[^/]+) was in the app",
  "/growth/[id]/parent": "a link on a child's page (click four)",
  "/growth/[id]/report": "a link on a child's page (click four)",
  "/growth/[id]/map": "a link on a child's page (click four): the child's maths map (ADR 0197 item 4)",
  "/setup/families/[id]": "a family's row on Families, which needs a family the test database does not hold (tests/u146-family.spec.ts opens it with rows)",
  "/fees/remind": "the Fee list's \"Remind on WhatsApp\" for the families ticked: a form's action, never a link",
  "/setup/curriculum/studio/[id]/lessons/[code]": "a lesson's row of a Studio build, which needs a build the test database does not hold",
  "/setup/curriculum/studio/[id]/prompt/[step]": "a step's Prompt link of a Studio build, which needs a build the test database does not hold",
  "/work/events/[id]": "an event's row on Work › Events, which needs an event the test database does not hold (tests/u260-events.spec.ts opens it with rows)",
  "/work/tasks/[id]": "a task's row on an event's page or On me, which needs a task the test database does not hold (tests/u260-task.spec.ts opens it with rows)",
  "/work/playbooks/[id]": "a playbook's row on Work › Playbooks, which needs a playbook the test database does not hold (tests/u260-playbooks.spec.ts opens it with rows)",
  "/setup/question-bank/[key]": "a question's row on the question bank once a skill is chosen: Curriculum, Question bank, a skill, then the question is click four (17 Dec 2026: the bank lists skills until one is chosen)",
  "/children/assessments/parent-notes": "an assessment's \"Sign N notes\" action or On me's notes line, drawn only when a note waits to be signed, which needs marked papers the test database does not hold",
};

test("5. the sections are exactly the lines of the rail (ADR 0171) and Setup, and every route belongs to one or sits outside the menu by name", () => {
  expect(SECTIONS.map((g) => g.label)).toEqual(["My day", "Parent questions", "Notices", "Staff chat", "Children", "Families", "Attendance", "Timetable", "Daycare, clubs, bus", "Events", "Curriculum", "Assessments", "Fees", "Staff", "Leave", "Claims", "Stock", "Setup"]);
  expect(sectionOf("/children/assessments")?.key).toBe("assessments");
  expect(sectionOf("/children/assessments/x~y~z~w/1")?.key).toBe("assessments");
  expect(sectionOf("/growth/x")?.key).toBe("children");
  // the question bank and its library are the Curriculum line's pages since the 17 Dec library rebuild (lib/menu.ts)
  for (const r of ["/library", "/setup/question-bank", "/setup/curriculum", "/setup/skills/approve"]) expect(sectionOf(r)?.key, r).toBe("curriculum");
  for (const r of ["/setup/classes", "/timetable/rules", "/setup/how-it-works"]) expect(sectionOf(r)?.key, r).toBe("setup");
  // Money, and Daycare, clubs, bus: each one line for all of its pages wherever they sit (ADR 0293, ADR 0321); Staff is a part of School setup
  for (const r of ["/fees/bank", "/money/approve", "/setup/finance/profit"]) expect(sectionOf(r)?.key, r).toBe("fees");
  for (const r of ["/fees/care", "/fees/transport"]) expect(sectionOf(r)?.key, r).toBe("care");
  for (const r of ["/setup/staff", "/setup/roles", "/staff/one-to-one"]) expect(sectionOf(r)?.key, r).toBe("staff");
  expect(sectionOf("/timetable?view=fortnight")?.key).toBe("timetable");
  // the pages outside the menu: help, feedback, the password, the refusal page, and (CP-58: Materials left the Timetable group of the menu, its page
  // kept at its address and reached from the lesson panel's Materials tab) the review of the materials notes the system could not read
  const outside = routes().filter((r) => !sectionOf(r.replace(/\[[^\]]+\]/g, "x")));
  expect(outside.sort()).toEqual(["/educator/materials/review", "/feedback", "/guide", "/refused"].sort());
});

// a file the page links to (a PDF, an image), not a page: a question's address has dots in its key (/setup/question-bank/SUB.2D2D.REG0-…)
// and is a page
const FILE = /\.(pdf|png|jpe?g|svg|webp|ico|css|js|json|txt|xml|csv|zip)$/i;

test("5. each route is reached by clicking from the bar in at most three clicks", async ({ playwright }) => {
  test.setTimeout(300_000);
  const api = await playwright.request.newContext({ baseURL: "http://localhost:3100", extraHTTPHeaders: { cookie: `cs_staff=${sessionFor("e2e@cornerstone.test")}` } });
  const hrefsOf = async (url: string): Promise<string[]> => {
    // a redirect inside the site is followed; one out of it (a WhatsApp link, wa.me) is not: it is not a page of the app
    let res = await api.get(url, { maxRedirects: 0 });
    for (let hop = 0; hop < 5 && res.status() >= 300 && res.status() < 400; hop++) {
      const to = new URL(res.headers()["location"] ?? "", "http://localhost:3100");
      if (to.host !== "localhost:3100") return [];
      res = await api.get(to.pathname + to.search, { maxRedirects: 0 });
    }
    if (!res.ok()) return [];
    const html = await res.text();
    return [...html.matchAll(/<a\b[^>]*?\shref="([^"#]*)[^"]*"/g)].map((m) => m[1].replace(/&amp;/g, "&")).filter((h) => h.startsWith("/") && !h.startsWith("//") && !h.startsWith("/api/") && !h.startsWith("/_next") && !FILE.test(h));
  };
  // clicks: from the bar (a door, help, the account, report a problem), then two more
  let frontier = new Set(await hrefsOf("/today"));
  const reached = new Set<string>();
  const seen = new Set<string>();
  for (let click = 1; click <= 3; click++) {
    const next = new Set<string>();
    for (const href of frontier) {
      reached.add(href.split("?")[0]);
      if (click === 3 || seen.has(href)) continue;
      seen.add(href);
      for (const h of await hrefsOf(href)) next.add(h);
    }
    frontier = next;
  }
  const all = routes();
  const lost = all.filter((r) => ![...reached].some((h) => pattern(r).test(h)));
  const missed = lost.filter((r) => !(r in NOT_BY_CLICK) && r !== OWNER_ONLY && !r.startsWith(`${OWNER_ONLY}/`));
  expect(missed, `routes no three clicks from the bar reach (class ${SECTION}, children ${Object.keys(rows.children).length})`).toEqual([]);
  expect(Object.keys(NOT_BY_CLICK).filter((r) => !all.includes(r)), "a route that is not in the app").toEqual([]);
});
