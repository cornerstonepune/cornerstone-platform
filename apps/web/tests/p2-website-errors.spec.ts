/**
 * An error a page raises is recorded by the page's pattern, for the live watcher (goals/p2-live-is-watched.yaml). The
 * insert runs as the website's own role when CI gives it one, so the grant is proved with the columns.
 */
import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { recordError } from "../lib/web-errors";

const owner = postgres(process.env.DATABASE_URL!, { max: 1 });
const web = postgres(process.env.TEST_WEB_DATABASE_URL ?? process.env.DATABASE_URL!, { max: 1 });

test.afterAll(async () => {
  await owner.end();
  await web.end();
});

test("an error a page raises is recorded by its page pattern, as the website's own role", { tag: "@core" }, async () => {
  const route = `/p2-${randomUUID().slice(0, 8)}/[id]`;
  await recordError(web, route, "render", "123456789");
  const rows = await owner<{ kind: string; digest: string }[]>`select kind, digest from web_error where route = ${route}`;
  expect(rows).toEqual([{ kind: "render", digest: "123456789" }]);
  await owner`delete from web_error where route = ${route}`;
});

test("the record says what kind of error it was, the database's code and the website's own frame, never the message (ADR 0218)", { tag: "@core" }, async () => {
  const route = `/p2-${randomUUID().slice(0, 8)}/[id]`;
  const e = Object.assign(new Error("Asha Rao has no row"), { name: "PostgresError", code: "57014" });
  e.stack = "PostgresError: Asha Rao has no row\n    at read (/srv/node_modules/postgres/src/connection.js:790:26)\n    at Page (/var/task/apps/web/.next/server/app/(app)/growth/[id]/page.js:1:4321)";
  await recordError(web, route, "render", "42", e);
  const rows = await owner<{ name: string; code: string; frame: string }[]>`select name, code, frame from web_error where route = ${route}`;
  expect(rows).toEqual([{ name: "PostgresError", code: "57014", frame: "/var/task/apps/web/.next/server/app/(app)/growth/[id]/page.js:1:4321" }]);
  expect(JSON.stringify(rows)).not.toContain("Asha");
  // an error that is not an object records the digest alone
  await recordError(web, route, "route", "43", "text");
  expect((await owner`select name, code, frame from web_error where route = ${route} and digest = '43'`)[0]).toEqual({ name: null, code: null, frame: null });
  await owner`delete from web_error where route = ${route}`;
});
