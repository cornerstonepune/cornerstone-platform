/**
 * U968 — a fixed part of the day is one card that keeps its padding, and the lessons around it stay on the scale (issue 968).
 * u90's two card rules (cardGaps, cardInsides) on the timetable went red on 30 Nov 2026 only because the calendar reached a
 * week with fixed parts of the day: the band was a card with no padding, 34 px tall, so the lessons above and below it sat 58 px
 * apart. This holds the same two rules on a named week (Fortnight 10, Monday 23 Nov 2026, loaded into the tests' K2 class), so
 * it never goes green or red by the date. The rules are copied from u90-design-system.spec.ts, unchanged.
 * Wireframe S6-timetable (approved): a band is a full-width quiet strip with its icon, its name and its start time.
 */
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { loadFortnight10, timetableSwitch } from "./educator-screens";
import { SECTION, k2Class } from "./k2-rows";

const sql = postgres(process.env.DATABASE_URL!, { max: 2 });
const MONDAY = "2026-11-23"; // Fortnight 10, week A
const GRID = "[data-block=FortnightGrid]";
const CARD = "[data-card]";
let klass = "";

test.beforeAll(async () => {
  ({ klass } = await k2Class(sql));
  loadFortnight10(SECTION);
  await timetableSwitch(sql, true);
});
test.afterAll(async () => {
  await timetableSwitch(sql, false);
  await sql.end();
});

// u90-design-system.spec.ts cardGaps, unchanged
async function cardGaps(page: Page) {
  return page.evaluate((sel) => {
    const bad: string[] = [];
    const parents = new Set<Element>();
    document.querySelectorAll(sel).forEach((c) => c.parentElement && parents.add(c.parentElement));
    for (const p of parents) {
      const kids = [...p.children].filter((k) => k.matches(sel) && getComputedStyle(k).display !== "none").map((k) => ({ k, r: k.getBoundingClientRect() })).filter((x) => x.r.width > 0);
      for (let i = 0; i < kids.length; i++)
        for (let j = i + 1; j < kids.length; j++) {
          const a = kids[i].r, b = kids[j].r;
          const overX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const overY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          const gap = overX > 1 ? Math.max(b.top - a.bottom, a.top - b.bottom) : overY > 1 ? Math.max(b.left - a.right, a.left - b.right) : null;
          if (gap !== null && gap <= 64 && !(gap >= 11.5 && [12, 20, 32, 48, 64].some((s) => Math.abs(s - gap) < 0.6))) bad.push(`${gap.toFixed(1)}px between ${String(kids[i].k.className).slice(0, 30)} and ${String(kids[j].k.className).slice(0, 30)}`);
        }
    }
    return bad;
  }, CARD);
}

// u90-design-system.spec.ts cardInsides, unchanged
async function cardInsides(page: Page) {
  return page.evaluate((sel) => {
    const bad: string[] = [];
    const framed = (e: Element) => {
      const cs = getComputedStyle(e);
      return parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== "none" && parseFloat(cs.borderLeftWidth) > 0;
    };
    for (const c of document.querySelectorAll(sel)) {
      const cs = getComputedStyle(c), r = c.getBoundingClientRect();
      if (cs.display === "none" || r.width === 0) continue;
      const name = `${c.tagName.toLowerCase()}.${String(c.className).slice(0, 30)}`;
      const outer = c.parentElement?.closest(sel);
      const line = !!outer && !framed(c) && cs.backgroundColor === "rgba(0, 0, 0, 0)"; // what the browser reports for no background, not a colour we set: loop-allow-color
      if (!c.hasAttribute("data-flush") && !line && Math.min(parseFloat(cs.paddingLeft), parseFloat(cs.paddingRight), parseFloat(cs.paddingTop), parseFloat(cs.paddingBottom)) < 11.5) bad.push(`${name}: padding ${cs.padding}`);
      if (outer && !line) {
        const o = outer.getBoundingClientRect();
        const inset = Math.min(r.left - o.left, o.right - r.right, r.top - o.top);
        if (inset < 4) bad.push(`${name}: ${inset.toFixed(1)}px from the edge of the card around it`);
      }
    }
    return bad;
  }, CARD);
}

/** The grid's rows top to bottom, as "band" or "lesson", read from what is drawn (one entry per row of the first week). */
async function rowKinds(page: Page) {
  return page.locator(`${GRID} .b-fgrid`).first().evaluate((g) => {
    const tops = new Map<number, string>();
    for (const k of g.children) {
      const r = k.getBoundingClientRect();
      if (r.height === 0 || k.classList.contains("b-dh")) continue;
      const kind = k.classList.contains("b-band") || k.querySelector(".b-band") ? "band" : k.matches(".b-cell, .b-cell-w, .b-slot") ? "lesson" : "";
      if (kind) tops.set(Math.round(r.top), tops.get(Math.round(r.top)) === "band" ? "band" : kind);
    }
    return [...tops].sort((a, b) => a[0] - b[0]).map(([, k]) => k);
  });
}

for (const vp of [{ width: 1440, height: 900 }, { width: 400, height: 800 }])
  for (const view of ["week", "day"])
    test(`at ${vp.width}px, the ${view} of a named K2 day: each band is one padded card, the lessons around it a scale step apart, nothing cut`, async ({ page }) => {
      await page.setViewportSize(vp);
      await page.goto(`/timetable?class=${klass}&view=${view}&day=${MONDAY}`);
      await page.waitForLoadState("networkidle");
      const bands = page.locator(`${GRID} .b-band`);
      // the week this test is for: two bands in a row, and a band with a lesson above and below it
      const rows = (await rowKinds(page)).join(" ");
      expect(rows, "two bands in a row").toContain("band band");
      expect(rows, "a band between two lessons").toMatch(/lesson band lesson/);
      // what the strip shows stays (S6-timetable): its start time and its name, in that order, and its icon
      await expect(bands.first()).toContainText("08:30");
      await expect(bands.first()).toContainText("Settling + Outdoor free play");
      await expect(bands.first().locator("svg")).toHaveCount(1);
      // the two rules of u90, on this page
      expect.soft(await cardGaps(page), "cards never touch and keep a scale gap").toEqual([]);
      expect.soft(await cardInsides(page), "a card keeps its padding").toEqual([]);
      // a band's words are never cut: its name fits its strip, across and down
      const cut = await bands.evaluateAll((els) =>
        els.flatMap((b) => [...b.querySelectorAll<HTMLElement>(".b-band-body, .b-band-tm")].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => (e.textContent ?? "").trim())),
      );
      expect.soft(cut, "band words cut off").toEqual([]);
    });
