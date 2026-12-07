// Runs before `next build` on Vercel (vercel.json). Incident 2026-12-07: the live database password was changed by
// hand and the website went on with the old one; then DATABASE_URL was re-pasted with the session pooler's port, whose
// 15 connections a burst of functions filled, and every page failed again. A production build now stops here when
// either is true, so Vercel keeps serving the deployment before it. Preview and local builds are not checked.
// Never prints the address: a driver error can quote it whole, password included (docs/deploy.md).
import postgres from "postgres";

if (process.env.VERCEL_ENV !== "production") process.exit(0);

const fail = (why) => {
  console.error(`check-live-env: ${why}. See docs/runbooks/live-database-password.md. The live site is unchanged.`);
  process.exit(1);
};

const raw = process.env.DATABASE_URL;
if (!raw) fail("DATABASE_URL is not set for Production");
let url;
try {
  url = new URL(raw);
} catch {
  fail("DATABASE_URL is not a valid URL (a % or ! in the password must be written %25 or %21)");
}
if (url.hostname.endsWith("pooler.supabase.com") && url.port !== "6543") {
  fail(`DATABASE_URL uses port ${url.port || "default"}; the website must use the transaction pooler, port 6543`);
}

const sql = postgres(raw, { max: 1, prepare: false, connect_timeout: 10, idle_timeout: 1, onnotice: () => {} });
try {
  await Promise.race([
    sql`select 1 as ok`,
    new Promise((_, reject) => setTimeout(() => reject(new Error("no answer in 15 s")), 15_000)),
  ]);
} catch (e) {
  const code = e && typeof e === "object" && "code" in e ? String(e.code) : "";
  fail(`DATABASE_URL could not log in to the live database${code ? ` (${code})` : ""}`);
} finally {
  await sql.end({ timeout: 2 }).catch(() => {});
}
console.log("check-live-env: DATABASE_URL is on the transaction pooler and logs in");
