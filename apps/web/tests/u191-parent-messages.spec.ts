/**
 * U191 — SO-parent-console, /parent/messages (ADR 0191, #1274): WhatsApp and the page are one list. Never layout.
 *   1 the Messages tab shows the parent's own WhatsApp chat: their words and the school's answer with its name, the
 *     state in words; a staff note in the same chat never shows; another number's chat never shows
 *   2 a request sent on the page shows in the same list with its answer
 *   3 Home's "What you sent" links to the whole list
 * The run's own Chatwoot (tests/fake-chatwoot.mjs) through the engine; rows from tests/parent-desk-rows.ts; all made up.
 */
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { CHATWOOT_PORT } from "../playwright.config";
import {
  aDesk,
  aRequest,
  forgetDesk,
  parentSignedIn,
  type DeskRows,
} from "./parent-desk-rows";

test.describe.configure({ mode: "serial" });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const TAG = `U191${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const now = Math.floor(Date.now() / 1000);
let d: DeskRows;

const msg = (
  id: number,
  type: number,
  text: string,
  at: number,
  name: string,
  priv = false,
) => ({
  id,
  content: text,
  message_type: type,
  private: priv,
  created_at: at,
  sender_type: type === 0 ? "Contact" : "User",
  sender: { name },
});
const chat = (
  id: number,
  phone: string,
  status: string,
  last: ReturnType<typeof msg>,
) => ({
  id,
  labels: ["concern"],
  status,
  inbox_id: 3,
  can_reply: true,
  timestamp: last.created_at,
  last_non_activity_message: last,
  meta: { sender: { name: "A parent", phone_number: `+91${phone}` } },
});

test.beforeAll(async () => {
  d = await aDesk(sql, TAG);
  const answer = msg(
    13,
    1,
    `From Monday the bus leaves at 3:40 ${TAG}`,
    now - 3600,
    "Asha Almond",
  );
  const state = {
    conversations: [
      chat(9191, d.phone, "open", answer),
      chat(
        9192,
        "9000019192",
        "open",
        msg(21, 0, `Not this family ${TAG}`, now - 60, "Someone"),
      ),
    ],
    messages: {
      9191: [
        msg(
          11,
          0,
          `Will the bus timing change ${TAG}?`,
          now - 7200,
          "A parent",
        ),
        msg(
          12,
          1,
          `Staff only: check with transport ${TAG}`,
          now - 5400,
          "Dev Dill",
          true,
        ),
        answer,
      ],
      9192: [msg(21, 0, `Not this family ${TAG}`, now - 60, "Someone")],
    },
  };
  const r = await fetch(`http://127.0.0.1:${CHATWOOT_PORT}/__test/state`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(state),
  });
  if (!r.ok) throw new Error("the fake Chatwoot did not take the chats");
});
test.afterAll(async () => {
  await forgetDesk(sql, d);
  await sql.end();
});

test("1. the parent's WhatsApp chat shows, without staff notes or another number's chat", async ({
  browser,
}) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto("/parent/messages");
  await expect(
    page
      .getByRole("navigation", { name: "Parent menu" })
      .getByRole("link", { name: "Messages" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByText(`Will the bus timing change ${TAG}?`),
  ).toBeVisible();
  await expect(
    page.getByText(`From Monday the bus leaves at 3:40 ${TAG}`),
  ).toBeVisible();
  await expect(page.getByText("Asha Almond").first()).toBeVisible();
  await expect(page.getByText("Answered").first()).toBeVisible();
  await expect(
    page.getByText(`Staff only: check with transport ${TAG}`),
  ).toHaveCount(0);
  await expect(page.getByText(`Not this family ${TAG}`)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "New message" })).toHaveAttribute(
    "href",
    "/parent/send?kind=concern",
  );
  await ctx.close();
});

test("2. a request sent on the page shows in the same list", async ({
  browser,
}) => {
  await aRequest(sql, d.mother, "concern", `Lunch box left at school ${TAG}`);
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto("/parent/messages");
  await expect(page.getByText(`Lunch box left at school ${TAG}`)).toBeVisible();
  await expect(
    page.getByText(`Will the bus timing change ${TAG}?`),
  ).toBeVisible();
  await ctx.close();
});

test("3. Home's What you sent links to the whole list", async ({ browser }) => {
  const ctx = await parentSignedIn(browser, d.mother, d.phone);
  const page = await ctx.newPage();
  await page.goto("/parent");
  await expect(
    page
      .getByRole("region", { name: "What you sent" })
      .getByRole("link", { name: "See all" }),
  ).toHaveAttribute("href", "/parent/messages");
  await ctx.close();
});
