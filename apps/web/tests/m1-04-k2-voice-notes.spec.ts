/**
 * M1-04 — the K2 voice-note screens (goals/m1-04-k2-screens.yaml). Nimish, 3 Nov 2026: "All parts should just function
 * like a well-oiled machine, right?" What needs doing carries Record a note and Notes to confirm; Record sends her
 * recording to the engine; Confirm shows what she said beside the class already marked, red problems first; the typed
 * path (the old form) is "Type the marks" on Record, and Confirm on the note it makes is her confirmation. All of it
 * behind voice.screens_enabled. Moved to the screens of UI-3a (Record, Notes, Confirm); the old addresses are gone. Record then merged
 * into the lesson page (page charter Part C, "Record: merge into B4"): Record and Type the marks are on a lesson of the class, /period/<id>.
 *
 * Placeholder rows only: a K2 class of the test's own ("M104"), 22 children known by Sr. No. alone, two activities
 * numbered 904 and 907, and the signed-in tester on the staff list with a grant for that class. Notes are made as the
 * engine makes them (drafted, with a typed transcript); no recording of anyone. The switch is on only inside a test.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { aK2Note, k2Class, k2Lesson, noNotesWaiting, ROLLS, voiceSwitch } from "./k2-rows";
import { timetableSwitch } from "./educator-screens";
import { SIGNED_IN } from "../playwright.config";
import { blankWork, countLine, daysLate, findActivities, listsOf, moveTo, paint, problemsOf, type Activity, type Work } from "../lib/voice-check";
import { panel, workRow } from "./today-work";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
// written beside the contact sheet Nimish reads (docs/screens/m1-04/index.html), never into test-results/, which each
// run empties: the pictures in the pull request are the ones this spec last took
const SHOTS = path.resolve(__dirname, "../../../docs/screens/m1-04");
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };
let klass: string;
let staff: string;
let lesson: string;

const observations = (note: string) => sql<{ n: number }[]>`select count(*)::int as n from activity_observation where note_id = ${note}`;
const marksOf = (note: string) => sql<{ outcome: string; n: number }[]>`
  select outcome, count(*)::int as n from activity_observation where note_id = ${note} group by outcome order by outcome`;
const noteIn = (url: string) => url.split("/").pop()!;

// `fullPage` false: the first screen only (My day lists the whole school's waiting work, so its full page is long and heavy to send)
async function shoot(page: Page, name: string, fullPage = true) {
  for (const [size, at] of [["1280", DESKTOP], ["390", PHONE]] as const) {
    await page.setViewportSize(at);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${size}.png`), fullPage });
  }
  await page.setViewportSize(DESKTOP);
}

test.beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  ({ klass, staff } = await k2Class(sql));
  lesson = await k2Lesson(sql, klass, "03:48");
});
test.afterAll(async () => {
  await voiceSwitch(sql, false);
  await timetableSwitch(sql, false);
  await sql.end();
});
test.beforeEach(async ({ page }) => {
  await voiceSwitch(sql, true);
  await timetableSwitch(sql, true);
  await page.setViewportSize(DESKTOP);
});

test("while voice notes are switched off no K2 group shows and every K2 address is not found", async ({ page }) => {
  const note = await aK2Note(sql, { klass, staff }, "Activity 904. Above 3.");
  await voiceSwitch(sql, false);
  await page.goto("/my-day");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^My day/);
  await expect(page.locator("[data-row=group-record], [data-row=group-notes]")).toHaveCount(0);
  // a page streams, so its status is 200 and it says so (as tests/s7-paper-from-library.spec.ts reads one); the recording is 404
  for (const url of [`/notes/${note}`, `/notes?open=note:${note}`]) {
    await page.goto(url);
    await expect(page.getByText("This page could not be found."), url).toBeVisible();
  }
  // the lesson still opens (its grid is not behind the switch), with nothing to record
  await page.goto(`/period/${lesson}`);
  await expect(page.locator("[data-child-levels]")).toBeVisible();
  await expect(page.locator("[data-record], [data-record-lesson]")).toHaveCount(0);
  expect((await page.request.get(`/api/voice/${note}`)).status()).toBe(404);
});

test("Today's waiting on you carries Record a note and Notes to confirm, and a task opens its note", async ({ page }) => {
  await noNotesWaiting(sql, { klass, staff });
  const note = await aK2Note(sql, { klass, staff }, "Activity 904. Above 3, 7. Below 5. Absent 9. The rest did as expected.");
  await page.goto("/my-day?show=work&all=1");
  const record = workRow(page, "record").first().locator("xpath=..");
  await expect(record.getByRole("link", { name: "Record a note" })).toBeVisible();
  const notes = workRow(page, "notes").first();
  // My day's waiting work is a lane table (components/lane-table.tsx): the card is the row's link, its count and state are in the row
  const notesRow = notes.locator("xpath=ancestor::tr[1]");
  await expect(notesRow.locator(".b-progress")).toHaveText("1 to confirm");
  await expect(notesRow.locator("[data-status=toConfirm]").first()).toBeVisible();
  await notes.click();
  await panel(page).locator(`a[data-action=note][href="/notes/${note}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/notes/${note}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Confirm what the reader heard");
  await page.goto("/my-day?open=wait:group-record");
  // a note is recorded on a lesson (page charter B4): the row opens Today, which lists them
  await expect(panel(page).locator('a[href="/my-day"]').first()).toBeVisible();
  await shoot(page, "1-today", false);
});

test("the board's rules: a stranger, a child in two lists, no activity, a future date, each red until fixed, and the count line adds up", () => {
  const acts: Activity[] = [{ code: "A904", no: "904", name: "Placeholder sorting" }, { code: "A907", no: "907", name: "Placeholder counting" }];
  const ctx = { enrolled: ROLLS, klass: "K2 M104", activities: acts, today: "2026-11-03" };
  let w: Work = { ...blankWork("2026-11-03"), marks: { "31": ["above"], "3": ["below", "absent"] } };
  expect(problemsOf(w, ctx).map((p) => p.text)).toEqual(["#3 is in Below and Absent", "#31 is not in K2 M104. Which child?", "Which activity? Search by number or name.", "Pick the level you expected."]);
  w = moveTo(w, "31", "4");
  w = { ...paint(w, "3", "absent"), activity: "A904", level: 2 };
  expect(problemsOf(w, ctx)).toEqual([]);
  expect(problemsOf({ ...w, day: "2026-11-04" }, ctx).map((p) => p.text)).toEqual(["That date is in the future. Pick the date."]);
  expect(countLine(w, ROLLS)).toBe("2 named; the other 20 not seen");
  expect(countLine({ ...w, rest: true }, ROLLS)).toBe("1 above, 1 absent, 20 as expected = 22");
  expect(listsOf(w)).toEqual({ above: ["4"], below: [], not_willing: [], absent: ["3"] });
  expect(paint(paint(w, "4", "above"), "4", "above").marks["4"]).toEqual(["above"]); // off, then on again
  expect(findActivities(acts, "907").map((a) => a.code)).toEqual(["A907"]);
  expect(findActivities(acts, "sort").map((a) => a.code)).toEqual(["A904"]);
  const none: Activity = { code: "A000", no: "", name: "Placeholder unnumbered" };
  expect(findActivities([...acts, none], "unnumbered").map((a) => a.code)).toEqual(["A000"]); // by its name, never lost
  expect(findActivities([...acts, none], "9").map((a) => a.code)).toEqual(["A904", "A907"]); // a number never matches it
  // heard at 03:54 in Pune on 4 Nov (22:24 UTC on 3 Nov), about 3 Nov: a day late, by the school's clock
  expect(daysLate("2026-11-03", "2026-11-03T22:24:00Z", "Asia/Kolkata")).toBe(1);
  expect(daysLate("2026-11-04", "2026-11-03T22:24:00Z", "Asia/Kolkata")).toBe(0);
});

test("Confirm shows what she said beside the class already marked, red problems first, the button off until each is fixed, then writes her observations", async ({ page }) => {
  const note = await aK2Note(sql, { klass, staff }, "Activity 904, level 2. Above 3. Below 31. Absent 3. The rest did as expected.");
  await page.goto(`/notes/${note}`);
  const heard = page.locator("[data-heard]");
  await expect(heard.locator("[data-line=above]")).toContainText("Above 3");
  await expect(heard.locator("[data-line=below]")).toContainText("Below 31");
  await expect(page.locator("[data-cell-mark=above]")).toHaveCount(1);
  await expect(page.locator("[data-roll='3']")).toHaveAttribute("data-cell-mark", "above"); // the first of its two marks
  const problems = page.locator("[data-problem]");
  await expect(problems).toHaveText([/#3 is in Above and Absent/, /#31 is not in K2 M104\. Which child\?/]);
  await expect(page.locator("[data-problems] [data-status=fixThis]").first()).toBeVisible();
  const confirm = page.getByRole("button", { name: "Confirm this note" });
  await expect(confirm).toBeDisabled();
  await expect(page.locator("[data-roll] [data-tone=act], [data-roll].text-terracotta")).toHaveCount(0); // a child is never red
  await shoot(page, "3-confirm-with-problems");
  await page.getByRole("button", { name: "Tap the child who is #31" }).click();
  await page.locator("[data-roll='12']").click();
  await page.getByRole("button", { name: "Keep Absent" }).click();
  await expect(problems).toHaveCount(0);
  await expect(page.locator("[data-count-line]")).toHaveText("1 below, 1 absent, 20 as expected = 22");
  await expect(confirm).toBeEnabled();
  await shoot(page, "4-confirm-ready");
  await confirm.click();
  await expect.poll(async () => (await observations(note))[0].n).toBe(22); // the page is at /notes/<id> before and after: wait for the write
  await page.goto(`/notes/${note}`);
  await expect(page.locator("main")).toContainText("Confirmed");
});

test("the form is paint mode: nothing ticked, the rest off, and Save under the count line writes the observations", async ({ page }) => {
  await page.goto(`/period/${lesson}`);
  await page.getByRole("button", { name: "Type the marks" }).first().click();
  await expect(page).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);
  const note = noteIn(page.url());
  await expect(page.locator("[data-cell-mark=none]")).toHaveCount(ROLLS.length);
  await expect(page.locator("[data-rest]")).toHaveAttribute("aria-checked", "false");
  await expect(page.locator("[data-count-line]")).toHaveText("0 named; the other 22 not seen");
  const save = page.getByRole("button", { name: "Confirm this note", exact: true });
  await expect(save).toBeDisabled();
  await shoot(page, "5-form-empty");
  await page.locator("[data-activity-search]").fill("907");
  await page.getByRole("button", { name: "907 · Placeholder counting activity" }).click();
  await page.getByRole("group", { name: "Level expected" }).getByRole("button", { name: "2" }).click();
  await page.locator("[data-roll='4']").click();
  await page.locator("[data-pick=below]").click();
  await page.locator("[data-roll='6']").click();
  await page.locator("[data-pick=absent]").click();
  await expect(page.locator("[data-count-line]")).toHaveText("2 named; the other 20 not seen");
  await page.locator("[data-rest]").click();
  await expect(page.locator("[data-count-line]")).toHaveText("1 below, 1 absent, 20 as expected = 22");
  await expect(save).toBeEnabled();
  await shoot(page, "6-form-filled");
  await save.click();
  await expect.poll(() => marksOf(note)).toEqual([
    { outcome: "absent", n: 1 },
    { outcome: "as_expected", n: 20 },
    { outcome: "below", n: 1 },
  ]);
});

test("Record sends her recording and opens the note being read; a refused microphone points to the form", async ({ browser }) => {
  const refused = await browser.newContext({ storageState: SIGNED_IN, viewport: DESKTOP });
  await refused.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
  });
  const no = await refused.newPage();
  await no.goto(`/period/${lesson}`);
  await expect(no.locator("[data-ux=action] [data-record]")).toBeVisible();
  await shoot(no, "2-record");
  await no.locator("[data-ux=action] [data-record]").click();
  await expect(no.locator("p[role=alert]")).toContainText("The phone did not let us record. Type the marks, or allow the microphone in settings.");
  await expect(no.locator("p[role=alert]").getByRole("button", { name: "Type the marks" })).toBeVisible();
  await refused.close();

  const allowed = await browser.newContext({ storageState: SIGNED_IN, viewport: DESKTOP });
  await allowed.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.resolve({ getTracks: () => [{ stop() {} }] } as unknown as MediaStream);
    class FakeRecorder {
      mimeType = "audio/webm";
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {}
      stop() {
        this.ondataavailable?.({ data: new Blob([new Uint8Array(4096)], { type: "audio/webm" }) });
        this.onstop?.();
      }
    }
    (window as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeRecorder;
  });
  const yes = await allowed.newPage();
  await yes.goto(`/period/${lesson}`);
  await yes.locator("[data-ux=action] [data-record]").click();
  await expect(yes.locator("[data-stop]")).toBeVisible();
  await yes.locator("[data-stop]").click();
  await expect(yes.locator("[data-playback]")).toBeVisible();
  await yes.locator("[data-send]").click();
  await expect(yes).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);
  await expect(yes.locator("[data-reading]")).toContainText("Reading your note");
  const sent = yes.url().split("/").pop()!;
  const [row] = await sql<{ status: string; staff_id: string }[]>`select status, staff_id::text from pii.educator_note where id = ${sent}`;
  expect(row).toEqual({ status: "received", staff_id: staff });
  await shoot(yes, "7-reading");
  await allowed.close();
});

test("with recording off, the K2 educator fills the form: no Record, no microphone, no recording kept or played", async ({ page }) => {
  await voiceSwitch(sql, true, false);
  const note = await aK2Note(sql, { klass, staff }, "Activity 904. Above 3. The rest did as expected.");
  await page.goto("/my-day?open=wait:group-record");
  const row = panel(page);
  await expect(row.locator('a[data-action=record][href="/my-day"]').first()).toHaveText(/type the marks/i);
  await page.goto(`/period/${lesson}`);
  await expect(page.locator("[data-record]")).toHaveCount(0);
  await expect(page.locator("[data-ux=action]").getByRole("button", { name: "Type the marks" })).toBeVisible();
  // no way to record the lesson; "How did it go?" keeps its own microphone (ADR 0274: the teacher's few words, said instead of typed,
  // turned to text and not kept), which is not the lesson's recording
  await expect(page.locator("main [data-icon=record]:not([data-how-it-went] [data-icon=record])")).toHaveCount(0);
  await page.goto(`/notes/${note}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Confirm what the reader heard");
  await expect(page.locator("main audio")).toHaveCount(0);
  expect((await page.request.get(`/api/voice/${note}`)).status()).toBe(404);
});

test("an activity the K2 sheet left without a number is found by its name and saved", async ({ page }) => {
  await page.goto(`/period/${lesson}`);
  await page.getByRole("button", { name: "Type the marks" }).first().click();
  await expect(page).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);
  const note = noteIn(page.url());
  await page.locator("[data-activity-search]").fill("unnumbered");
  await page.getByRole("button", { name: "Placeholder unnumbered activity", exact: true }).click();
  await expect(page.locator("[data-activity]")).toHaveAttribute("data-activity", "ACT-K2-M104-NONE");
  await page.getByRole("group", { name: "Level expected" }).getByRole("button", { name: "2" }).click();
  await page.locator("[data-roll='2']").click();
  await page.locator("[data-pick=above]").click();
  await page.getByRole("button", { name: "Confirm this note", exact: true }).click();
  await expect
    .poll(async () => (await sql<{ n: number }[]>`select count(*)::int as n from activity_observation where note_id = ${note} and activity_code = 'ACT-K2-M104-NONE'`)[0].n)
    .toBe(1);
});

test("a note that could not be read, or where nothing was heard, sends her to the form", async ({ page }) => {
  for (const [words, said] of [["mumble mumble.", "We could not read this note."], ["", "Nothing heard. Record again or type the marks."]]) {
    await page.goto(`/notes/${await aK2Note(sql, { klass, staff }, words)}`);
    await expect(page.locator("[data-could-not]")).toContainText(said);
    // the note names no lesson, so the marks are typed on one of Today's (page charter B4)
    await expect(page.locator("[data-to-form]")).toHaveAttribute("href", "/my-day");
    if (words) await shoot(page, "8-could-not-read");
  }
});

test("each K2 screen is shot at 1280 and 390 pixels with placeholder children", async () => {
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const shots = readdirSync(SHOTS).filter((f) => f.endsWith(".png"));
  const sheet = readFileSync(path.join(SHOTS, "index.html"), "utf8");
  for (const name of ["1-today", "2-record", "3-confirm-with-problems", "4-confirm-ready", "5-form-empty", "6-form-filled", "7-reading", "8-could-not-read"])
    for (const size of ["1280", "390"]) {
      const file = `${name}-${size}.png`;
      expect(shots, file).toContain(file);
      expect(sheet, `the contact sheet shows ${file}`).toContain(`src="${file}"`);
      expect(statSync(path.join(SHOTS, file)).size, `${file} is small enough to send`).toBeLessThan(300_000);
    }
});
