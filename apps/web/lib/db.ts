// The only Postgres connection in the app. Server modules only: never import from a client component.
import { existsSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { noteRead, noteSaid, testHooksOn } from "./test-hooks";

// On a developer's machine the repo's single .env lives two levels up, and Next only reads
// apps/web/.env*. On a server there is no file — DATABASE_URL is a real environment variable.
if (!process.env.DATABASE_URL) {
  const rootEnv = path.resolve(process.cwd(), "../../.env");
  if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
}

// Serverless runs many short-lived instances at once, so each holds a single connection and gives
// it up quickly; a long-lived server can keep a small pool. Deployed, DATABASE_URL must point at
// Supabase's *transaction* pooler (port 6543) — the session pooler keeps one server connection per
// client and a burst of functions will exhaust it. `prepare: false` is what transaction pooling
// requires, and is set either way.
const SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

type Sql = ReturnType<typeof postgres>;

// Never stack a query behind another on one connection: through the transaction pooler the third
// stacked query is never answered, and the live Question bank hung for five minutes on every click
// (ADR 0024). `max_pipeline` is postgres.js's own option — its source parses it beside `max` and
// `idle_timeout` — but its type file omits it; `node scripts/check-pooler.ts` fails if it ever
// stops working. It rules out `sql.begin` (the driver registers a transaction on a path this setting
// skips, and refuses it: UNSAFE_TRANSACTION); write what must land together as one statement.
const NEVER_STACK = { max_pipeline: 0 } as Record<string, number>;

function connect(url: string): Sql {
  // Check the shape here, so a malformed value fails with a message of our own. The driver's own
  // error quotes the whole connection string, password and all, straight into the build log.
  try {
    const parsed = new URL(url);
    if (!parsed.hostname || !parsed.pathname.replace("/", "")) throw new Error("no host or database");
  } catch {
    throw new Error(
      "DATABASE_URL is not a valid connection string. Expected " +
        "postgresql://user:password@host:6543/postgres — check for stray escaping.",
    );
  }
  if (SERVERLESS && url.includes(":5432/")) {
    console.warn(
      "DATABASE_URL uses the session pooler (5432) in a serverless runtime. Use the transaction " +
        "pooler (6543) or connections will run out under load.",
    );
  }
  return postgres(url, {
    ...NEVER_STACK,
    // The local copy the tests use (ADR 0025) runs on this machine without TLS; anything else must.
    ssl: ["127.0.0.1", "localhost"].includes(new URL(url).hostname) ? false : "require",
    prepare: false,
    // Eight connections keep a page's queries side by side now that none may stack. At four, live (18 Dec 2026, teachers'
    // morning) logged 96 waits of 2.6-3.3 s for a connection on the Assessments pages behind one 2 s statement, while the
    // database had room: the pooler (6543) shares its server connections, so a client connection costs it little.
    // Kept 20 s idle, not 5: a page opened a few seconds after the last one no longer pays for new connections.
    max: Number(process.env.DB_POOL_MAX) || (SERVERLESS ? 8 : 3), // DB_POOL_MAX: the pooler check sets 1 to prove one connection is shared
    idle_timeout: 20,
    connect_timeout: 10,
    // a test run only: every statement noted for the spec that explains them (lib/test-hooks.ts)
    ...(testHooksOn() ? { debug: noteSaid } : {}),
  });
}

// Importing this file must never need a database: `next build` loads every route to read its
// settings, and a Vercel Preview build has no DATABASE_URL. Without one, every use of `sql` — a query
// or `sql.json` — throws this instruction at the moment something asks for data, not at import.
function unset(): never {
  throw new Error(
    "DATABASE_URL is not set. Locally: copy .env.example to .env at the repo root. " +
      "On Vercel: add it in Project Settings → Environment Variables, using the transaction " +
      "pooler on port 6543.",
  );
}

declare global {
  var cornerstoneSql: Sql | undefined;
}

// One pool per process; dev's hot reload would otherwise open a new one on every edit.
const url = process.env.DATABASE_URL;
const absent = new Proxy<Sql>(unset as never, { get: () => unset });
/** The anonymous pool: it never says who is asking. For the path that works out who is asking (`staffList`), where the
 *  identity-carrying `sql` would wait on itself. Nothing else should use it. */
export const rawSql: Sql = globalThis.cornerstoneSql ?? (url ? connect(url) : absent);
if (process.env.NODE_ENV !== "production" && url) globalThis.cornerstoneSql = rawSql;

// ---- Who is asking (CP-2, ADR 0100). The signed-in person's staff id travels to Postgres with each query, as a
// transaction-local setting that `public.current_staff()` reads. This is the only place it is set, and the id comes only
// from the verified sign-in: `lib/auth.ts` registers the resolver; nothing here reads the request.
type Resolver = () => Promise<string | undefined>;
// The parts of a postgres.js query this file reaches into (its type file does not export them).
type PendingQuery = {
  handle: () => Promise<void>;
  executed: boolean;
  cursorFn?: unknown;
  onlyDescribe?: boolean;
  isRaw?: unknown;
  forEachFn?: (row: unknown) => void;
  resolve: (x: unknown) => void;
  reject: (x: unknown) => void;
  values: () => unknown;
  raw: () => unknown;
  forEach: (fn: (row: unknown) => void) => unknown;
};
declare global {
  var cornerstoneWhoIsAsking: Resolver | undefined;
}
// On globalThis, like the pool: Next may load this file once per bundle, and each copy must see the one resolver.
export function whoIsAsking(resolver: Resolver): void {
  globalThis.cornerstoneWhoIsAsking = resolver;
}

/** The setting's name, for scripts/check-pooler.ts to read it back without naming it a second time in its own text. */
export const IDENTITY_SETTING = "app.staff_id";

const UUID =/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function identity(): Promise<string | undefined> {
  try {
    const id = await globalThis.cornerstoneWhoIsAsking?.();
    return id && UUID.test(id) ? id : undefined; // the dev bypass has no id; never the text "undefined"
  } catch {
    return undefined; // outside a request (a script, a build) there is nobody asking
  }
}

/** The longest one statement of a request may run. A page stops waiting at PAGE_WAIT_MS (lib/deadline.ts), but its query
 *  kept running on the server: on live, 10 Dec 2026, two abandoned /worksheets/taxonomy queries ran 55 and 78 s and slowed
 *  every other page. Past this the server cancels it (57014), so nothing outlives the person who asked by much. */
// 17 Dec 2026: 7 s, under the page's 8 s (lib/deadline.ts PAGE_WAIT_MS). At 15 s the page had already answered "could not
// load" and its function stopped with the statement still running; when the server then cancelled it, nobody was left to
// roll back, and the session sat "idle in transaction (aborted)" for minutes holding one of the pooler's few connections.
// Enough of them and every page waited for a connection while the database itself was idle (live 18:15-18:30 UTC).
const STATEMENT_WAIT = "7s";
/** The longest a request's transaction may sit open with nothing running. A request cut off between its statements (a
 *  stopped function, a dropped page) left its transaction open: on live, 14 Dec 2026, three stayed "idle in transaction"
 *  for minutes after a stall, each holding one of the pooler's few connections, so pages kept failing. Past this the
 *  server ends that session and the pooler gets its connection back. Nothing of ours waits this long between statements. */
const IDLE_WAIT = "10s";

// One connection is held for the whole of the request's query, and nothing is stacked on it: BEGIN, the setting, the
// query, COMMIT, each awaited before the next. Under transaction pooling BEGIN pins one backend until COMMIT, so the
// setting cannot reach another request's query, and `true` (transaction-local) means it cannot outlive this one.
/** A query slower than this, or a wait for a connection longer than it, is said on the server's log by its first words and
 *  its times only, never its values (17 Dec 2026: pages failed at 8 s while the database showed nothing running). */
const SAY_SLOW_MS = 1500;
async function asking<T>(staff: string | undefined, run: (tx: Sql) => Promise<T>, what = ""): Promise<T> {
  const t0 = Date.now();
  const tx = await rawSql.reserve();
  const t1 = Date.now();
  try {
    // BEGIN and the settings in one round trip (the simple protocol takes two statements in one message): a page's every
    // query paid four trips (begin, settings, query, commit), and My day's eighty of them queued on CI's three connections
    // (22 Dec 2026, u65: 1.25 s against its 1 s). The values are written in, not bound, so each is checked to be what it
    // must be: the person's id a uuid (as `identity` already checks), the limits our own constants.
    if (staff !== undefined && !UUID.test(staff)) throw new Error("a staff id that is not a uuid");
    try {
      await tx.unsafe(
        `begin; select set_config('statement_timeout', '${STATEMENT_WAIT}', true), set_config('idle_in_transaction_session_timeout', '${IDLE_WAIT}', true)` +
          (staff ? `, set_config('app.staff_id', '${staff}', true)` : ""),
      ).simple();
      const t2 = Date.now();
      const out = await run(tx as unknown as Sql);
      await tx`commit`;
      const t3 = Date.now();
      if (t3 - t0 > SAY_SLOW_MS) console.warn(`slow query: ${t3 - t0} ms (connection ${t1 - t0}, begin ${t2 - t1}, query ${t3 - t2}) ${what}`);
      return out;
    } catch (e) {
      await tx`rollback`.catch(() => {});
      throw e;
    }
  } finally {
    tx.release();
  }
}

/** Several statements that must land together, each awaited before the next, on one connection: BEGIN, the person's setting, the
 *  statements, COMMIT. The way every signed-in query already runs, so it holds under the transaction pooler where `sql.begin` does not
 *  (above). For the few writes that hold a lock across two statements (lib/sign-off.ts); `run` is given the connection. */
export async function together<T>(run: (tx: Sql) => Promise<T>): Promise<T> {
  return asking(await identity(), async (tx) => {
    await tx`select set_config('lock_timeout', ${LOCK_WAIT}, true)`;
    return run(tx);
  });
}
/** How long a statement of `together` waits for a lock another person holds before it gives up (`heldByAnother`): long enough for a
 *  sign-off in flight to finish, short enough that a person is told to try again and not left looking at a page that does not answer. */
const LOCK_WAIT = "5s";
/** The lock a statement of `together` asked for was not given in time: another person holds it. Nothing of the transaction is kept. */
export const heldByAnother = (e: unknown) => (e as { code?: string } | null)?.code === "55P03";

/** The pool every page, route and action reads and writes through. With a signed-in person each query runs carrying
 *  their id; with nobody it is the plain pool. Same tagged-template shape as postgres.js, so call sites do not change. */
export const sql: Sql = new Proxy(rawSql, {
  apply(target, _this, args: unknown[]) {
    const strings = args[0] as { raw?: unknown } | undefined;
    // a helper (`sql("column")`), not a query
    if (!Array.isArray(strings?.raw)) return Reflect.apply(target, _this, args);
    // Built on the pool so it is still a postgres.js query, which is what lets it sit inside another query as a
    // fragment. `handle` is the one door postgres.js runs a query through (then, catch, finally, execute and forEach all
    // call it), so it is replaced here: the query runs once, on a connection that carries the identity.
    const query = Reflect.apply(target, _this, args) as PendingQuery;
    // Asked now, in the context that built the query, not when it is awaited: that is the context that knows the person.
    const asked = identity();
    const plain = query.handle;
    query.handle = async function (this: PendingQuery) {
      if (this.executed) return;
      this.executed = true; // before the first await: catch() and then() each call handle(), and the query must run once
      try {
        await noteRead((args[0] as unknown as string[]).join("?")); // the test hooks (lib/test-hooks.ts); nothing outside a test run
      } catch (e) {
        return this.reject(e);
      }
      const w0 = Date.now();
      const staff = await asked;
      if (Date.now() - w0 > SAY_SLOW_MS) console.warn(`slow sign-in lookup: ${Date.now() - w0} ms before a query could run`);
      if (!staff) {
        this.executed = false;
        return plain.call(this); // nobody asking: the plain pool, as before
      }
      if (this.cursorFn || this.onlyDescribe) return this.reject(new Error("cursor() and describe() are not available on a query made for a signed-in person"));
      const done = asking(staff, (tx) => {
        const q = (tx as unknown as (...a: unknown[]) => PendingQuery)(...args);
        if (this.isRaw === "values") q.values();
        else if (this.isRaw) q.raw();
        if (this.forEachFn) q.forEach(this.forEachFn);
        return q as unknown as Promise<unknown>;
      }, (args[0] as unknown as string[])[0].replace(/\s+/g, " ").trim().slice(0, 80));
      done.then(this.resolve, this.reject);
    };
    return query;
  },
});

// The school these rows belong to, as the engine names it (`db.tenant_slug()`): the website writes a few rows of its own.
export const TENANT_SLUG = process.env.TENANT_SLUG ?? "cornerstone-pune";
