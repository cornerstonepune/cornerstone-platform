import { defineConfig } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { retriesFor } from "./tests/retries";
import { TEST_TOKEN } from "./tests/github-server";

// The website as it runs on the public address — a production build, signed in with a real
// session cookie — against the local copy of the database (ADR 0025), never the live one. The live
// Question bank hung for five minutes while every test here passed against a development server
// (ADR 0024); a production build is what pre-loads links and what Vercel runs.
const root = path.resolve(__dirname, "../..");
if (existsSync(path.join(root, ".env"))) process.loadEnvFile(path.join(root, ".env"));
const COPY = process.env.TEST_DATABASE_URL ?? "";
// The website and the engine reach the copy as their own roles when given them (CI does: goals/p1-the-roles-hold.yaml),
// so a grant too narrow for a page or a route fails here; a spec's own rows are written as the owner, as a migration's.
// Off CI too, with the passwords bin/testdb gives them: a page reading a table its role may not passed here as the owner
// and failed only in CI (#1026, `pii.child`).
const as = (role: string, password: string) => {
  const u = new URL(COPY);
  u.username = role;
  u.password = password;
  return u.toString();
};
const AS_WEB = process.env.TEST_WEB_DATABASE_URL ?? (COPY && as("app_web", "ci-web"));
const AS_ENGINE = process.env.TEST_ENGINE_DATABASE_URL ?? (COPY && as("app_engine", "ci-engine"));
for (const url of [COPY, AS_WEB, AS_ENGINE]) {
  if (!["127.0.0.1", "localhost"].includes(url ? new URL(url).hostname : "")) {
    throw new Error("TEST_DATABASE_URL must name the local copy (bin/testdb) — refusing to test against any other database");
  }
}
// Every spec that reads rows for itself reads the copy.
process.env.DATABASE_URL = COPY;

export const WEB_PORT = 3100;
export const ENGINE_PORT = 8932;
// The run's own sender (tests/mail-server.ts): the forgotten-password flow is tested on the email it really sends.
export const MAIL_PORT = 8933;
// The run's own GitHub (tests/github-server.ts): a note from staff is tested on the issue it makes, never on GitHub.
export const GITHUB_PORT = 8934;
// The run's own Chatwoot (tests/fake-chatwoot.mjs): the parent desk's tickets are tested on its chats, never a real one.
export const CHATWOOT_PORT = 8935;
// Made fresh for each run, in the runner, and inherited by its workers and servers: the servers
// exist for one run on this machine, and no value here is ever a real secret.
process.env.E2E_AUTH_SECRET ??= randomBytes(24).toString("hex");
process.env.E2E_ENGINE_KEY ??= randomBytes(24).toString("hex");
process.env.E2E_CHATWOOT_TOKEN ??= randomBytes(24).toString("hex");
export const SIGNED_IN = path.join(__dirname, "test-results", ".signed-in.json");

export default defineConfig({
  testDir: "./tests",
  reporter: [["list"]],
  // One at a time: the specs share the copy's rows, and the outage tests lock tables every page reads.
  workers: 1,
  // A test that fails is run once more in CI and reported flaky if it then passes; twice failed fails the job (docs/adr/0094).
  retries: retriesFor(process.env.CI),
  globalSetup: "./tests/global-setup.ts",
  use: { baseURL: `http://localhost:${WEB_PORT}`, trace: "off", screenshot: "only-on-failure" },
  projects: [
    { name: "screens", testMatch: /screens\.spec\.ts/, use: { storageState: SIGNED_IN } },
    { name: "e2e", testMatch: /e2e\.spec\.ts/, use: { storageState: SIGNED_IN } },
    { name: "gate", testMatch: /gate\.spec\.ts/ },
    // signed out, like the gate: a person who has forgotten their password has no session
    { name: "password", testMatch: /gate-password\.spec\.ts/ },
    { name: "steps", testMatch: /[sumpe]\d+-[\w-]+\.spec\.ts/, use: { storageState: SIGNED_IN } },
    // Athena's journeys (e2e/athena-journey.ts): signed in like the screens, each step checked with axe
    { name: "journey", testDir: "./e2e", testMatch: /.*\.spec\.ts/, use: { storageState: SIGNED_IN } },
    { name: "map", testMatch: /workflows\.spec\.ts/, use: { storageState: SIGNED_IN } },
  ],
  webServer: [
    {
      command: "node tests/fake-chatwoot.mjs",
      url: `http://127.0.0.1:${CHATWOOT_PORT}/__test/health`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: { CHATWOOT_PORT: String(CHATWOOT_PORT), CHATWOOT_TOKEN: process.env.E2E_CHATWOOT_TOKEN },
    },
    {
      command: `.venv/bin/uvicorn engine.api.app:app --port ${ENGINE_PORT}`,
      cwd: path.join(root, "packages/engine"),
      url: `http://127.0.0.1:${ENGINE_PORT}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      // DESK_SEND is left unset: sending to parents stays off, as it is until Nimish turns the desk on (ADR 0147 item 8)
      env: {
        DATABASE_URL: AS_ENGINE,
        ENGINE_KEY: process.env.E2E_ENGINE_KEY,
        CHATWOOT_URL: `http://127.0.0.1:${CHATWOOT_PORT}`,
        CHATWOOT_ACCOUNT_ID: "1",
        CHATWOOT_API_TOKEN: process.env.E2E_CHATWOOT_TOKEN,
        CHATWOOT_INBOX_ID: "3",
      },
    },
    {
      command: `npx next build && npx next start --port ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}/login`,
      reuseExistingServer: false,
      timeout: 300_000,
      env: {
        NEXT_DIST_DIR: ".next-test",
        DATABASE_URL: AS_WEB,
        ENGINE_URL: `http://127.0.0.1:${ENGINE_PORT}`,
        ENGINE_KEY: process.env.E2E_ENGINE_KEY,
        AUTH_SECRET: process.env.E2E_AUTH_SECRET,
        AUTH_DEV_BYPASS: "0",
        NEXT_PUBLIC_VAPID_PUBLIC_KEY: "B" + "x".repeat(86), // the phone-alert card is drawn only where the site has a key (specs replace the browser's push API)
        NEXT_PUBLIC_SITE_URL: `http://localhost:${WEB_PORT}`, // lib/site-url.ts: the built site is production, which refuses without it
        SMTP_HOST: "127.0.0.1",
        SMTP_PORT: String(MAIL_PORT),
        SMTP_USER: "tests",
        SMTP_PASSWORD: "no secret of anyone's",
        SMTP_FROM: "assessment@cornerstone.test",
        GITHUB_API_URL: `http://127.0.0.1:${GITHUB_PORT}`,
        GITHUB_FEEDBACK_TOKEN: TEST_TOKEN,
        TEST_HOOKS: "1", // lib/test-hooks.ts: the reads a page makes are noted, and a test can slow or refuse them
      },
    },
  ],
});
