// Brings the practice site's reports into the live list, sends what waits to GitHub, and carries what became of each back (ADR 0289).
// Run by bin/sync-reports from GitHub Actions, which holds GitHub's own token for this repository. Prints counts only: the log is public.
//   LIVE=postgresql://… [PRACTICE=postgresql://…] GITHUB_FEEDBACK_TOKEN=… SITE=https://… node scripts/sync-reports.mts
import postgres from "postgres";
import { changeIssue, toolIssues } from "../lib/github.ts";
import { sendNotes } from "../lib/feedback-send.ts";
import { seenAs, type Seen } from "../lib/feedback-words.ts";

const TENANT = process.env.TENANT_SLUG ?? "cornerstone-pune";
const open = (url: string) =>
  postgres(url, { max: 1, prepare: false, connect_timeout: 15, connection: { statement_timeout: 20_000 }, ssl: ["127.0.0.1", "localhost"].includes(new URL(url).hostname) ? false : "require" });

/** False while a deploy has not yet given this database the columns: the next run does the work. */
const ready = async (db: postgres.Sql) =>
  (await db`select 1 from information_schema.columns where table_schema = 'public' and table_name = 'staff_note' and column_name = 'number'`).length === 1;

type Note = Record<"id" | "kind" | "doing" | "happened" | "how_often" | "route" | "role" | "classes" | "browser" | "reporter" | "status" | "state", string> & { number: number | null; issue_number: number | null; created_at: Date };

/** Adds a practice note to the other database, with its screenshot, unless it is there already. The live list gives it its number. */
async function copy(n: Note, from: postgres.Sql, to: postgres.Sql, numbered: "next" | "same"): Promise<void> {
  const [shot] = await from<{ type: string; bytes: Buffer }[]>`select type, bytes from staff_note_shot where note_id = ${n.id}`;
  await to.begin(async (tx) => {
    const made = await tx`
      insert into staff_note (id, tenant_id, kind, doing, happened, how_often, route, role, classes, browser, reporter, created_at, site, status, state, issue_number, number)
      select ${n.id}, t.id, ${n.kind}, ${n.doing}, ${n.happened}, ${n.how_often}, ${n.route}, ${n.role}, ${n.classes}, ${n.browser}, ${n.reporter}, ${n.created_at}, 'practice',
             ${n.status}, ${n.state}, ${n.issue_number}, ${numbered === "next" ? tx`nextval('staff_note_number')` : tx`${n.number}::int`}
      from tenant t where t.slug = ${TENANT} on conflict (id) do nothing returning id`;
    if (made.length && shot)
      await tx`insert into staff_note_shot (note_id, tenant_id, type, bytes) select ${n.id}, t.id, ${shot.type}, ${shot.bytes} from tenant t where t.slug = ${TENANT}`;
  });
}

const live = open(process.env.LIVE!);
const practice = process.env.PRACTICE ? open(process.env.PRACTICE) : null;
let failed = false;
try {
  if (!(await ready(live))) {
    console.log("live does not have ticket numbers yet: nothing done");
  } else {
    const both = practice && (await ready(practice)) ? practice : null;
    // 1. what was written on the practice site joins the live list, oldest first, and takes the next number
    if (both) {
      const fresh = await both<Note[]>`select * from staff_note where site = 'practice' and number is null order by created_at limit 200`;
      for (const n of fresh) await copy(n, both, live, "next");
      console.log(`from the practice site: ${fresh.length}`);
    }
    // 2. what waits goes to GitHub
    const zone = (await live<{ zone: string }[]>`select value #>> '{}' as zone from config where key = 'school.time_zone'`)[0]?.zone ?? "Asia/Kolkata";
    await sendNotes(live, { most: 50, zone, site: process.env.SITE ?? "" });
    const [{ waiting }] = await live<{ waiting: number }[]>`select count(*)::int as waiting from staff_note where status <> 'sent'`;
    console.log(`still waiting for GitHub: ${waiting}`);
    if (waiting) failed = true;
    // 3. a closed issue closes its ticket; a founder's word on a ticket reaches its issue
    const issues = await toolIssues();
    let moved = 0;
    for (const n of await live<{ id: string; issue_number: number; state: Seen; updated_at: Date }[]>`select id, issue_number, state, updated_at from staff_note where issue_number is not null`) {
      const issue = issues.get(n.issue_number);
      if (!issue) continue;
      const says = seenAs(issue);
      if (n.state === "done" || n.state === "notNow") {
        if (!issue.closed && (await changeIssue(n.issue_number, { close: n.state === "done" ? "completed" : "not_planned" }))) moved++;
      } else if (issue.closed && issue.closedAt && n.updated_at > new Date(issue.closedAt)) {
        // a founder opened the ticket again after its issue was closed: the later word wins
        if (await changeIssue(n.issue_number, { reopen: true })) moved++;
      } else if (issue.closed || (n.state === "received" && says !== "received")) {
        await live`update staff_note set state = ${says} where id = ${n.id} and state = ${n.state}`;
        moved++;
      } else if (n.state === "takenUp" && !issue.labels.includes("scope-locked") && (await changeIssue(n.issue_number, { addLabel: "scope-locked" }))) moved++;
    }
    console.log(`moved: ${moved}`);
    // 4. the practice site shows each its number and state; a school built afresh there gets its reports back
    if (both) {
      const theirs = await live<Note[]>`select * from staff_note where site = 'practice'`;
      const have = new Map((await both<{ id: string; k: string }[]>`select id, concat_ws(' ', number, status, state, issue_number) as k from staff_note where site = 'practice'`).map((r) => [r.id, r.k]));
      for (const n of theirs) {
        const k = [n.number, n.status, n.state, n.issue_number].filter((v) => v != null).join(" ");
        if (!have.has(n.id)) await copy(n, live, both, "same");
        else if (have.get(n.id) !== k) await both`update staff_note set number = ${n.number}, status = ${n.status}, state = ${n.state}, issue_number = ${n.issue_number} where id = ${n.id}`;
      }
    }
  }
} catch (e) {
  // the message alone: a driver error can carry a row's values
  console.error(`stopped: ${(e as { code?: string }).code ?? (e as Error).name}`);
  failed = true;
} finally {
  await Promise.all([live.end({ timeout: 5 }), practice?.end({ timeout: 5 })]);
}
process.exit(failed ? 1 : 0);
