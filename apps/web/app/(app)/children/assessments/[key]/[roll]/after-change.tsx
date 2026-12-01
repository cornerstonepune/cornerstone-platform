import Link from "@/components/link";
import { Card } from "@/components/cards";
import { DataTable } from "@/components/data-table";
import { Notice } from "@/components/parts";
import { StatusChip } from "@/components/status-chip";
import { assessmentHref } from "@/lib/assessment-ui";
import { Land } from "./land";
import { changeWords, KIND_WORDS, lostWords, many, refusedRolls, rowsOf, takeaway, type Copy, type Others } from "./others";
import { ToTheOthers } from "./to-the-others";

const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** After an edit of one copy of one paper for all: the question to the others, or what was changed once it was answered. */
export function AfterChange({ o, names, child, kind, assessment, lost, of, earlier, hidden, notNow, again, focus }: { o: Others; names: ReadonlyMap<string, string>; child: string; kind: string; assessment: string; lost: string; of: number; /** An earlier Apply had no answer, so it may still be made. */ earlier: boolean; hidden: React.ReactNode; notNow: string; again: string; focus: string }) {
  const took = o.copies.filter((c) => c.was);
  const rows = rowsOf(o, names, refusedRolls(lost));
  if (took.length)
    return (
      <>
        {lost ? <Notice tone="terracotta" alert><b>This click changed nobody.</b> {lostWords(lost, of, rows)} An earlier change to the others was made: it is listed here.</Notice> : null}
        <Done copies={o.copies} took={took} names={names} kind={kind} assessment={assessment} focus={focus} />
      </>
    );
  return (
    <Card as="section" tone="quiet" aria-labelledby="to-the-others" data-to-the-others="" className="grid grid-cols-[minmax(0,1fr)] content-start gap-[var(--space-2)]">
      <h2 id="to-the-others" className="text-body">Apply the same change to the others?</h2>
      {lost ? (
        <Land on={focus}>
          {earlier ? (
            <Notice tone="bamboo" alert>
              <b>This click changed nobody.</b> {lostWords(lost, of, rows)} {child}&rsquo;s own change stands. The earlier one, which had no answer, may still be made.
              <span className="mt-[var(--space-1)] block"><Link href={again} className="btn secondary" data-read-again="">Read the copies again</Link></span>
            </Notice>
          ) : (
            <Notice tone="terracotta" alert>
              <b>Nothing was changed for the others.</b> {lostWords(lost, of, rows)} {`${child}'s`} own change stands. Choose again:
            </Notice>
          )}
        </Land>
      ) : null}
      <p>{changeWords(o)}</p>
      {o.change.at ? <p>Where it goes: at number {o.change.at} on every copy, as on {child}&rsquo;s; on a copy shorter than that, at the end.</p> : null}
      <ToTheOthers key={rows.map((r) => r.qr + r.can).join()} rows={rows} take={takeaway(o, rows, !!lost)} hidden={hidden} notNow={notNow} />
    </Card>
  );
}

/** The others changed: each child's new code, those taken back from approved first. Nothing here approves anything. */
function Done({ copies, took, names, kind, assessment, focus }: { copies: Copy[]; took: Copy[]; names: ReadonlyMap<string, string>; kind: string; assessment: string; focus: string }) {
  const name = (c: Copy) => names.get(c.child_id) ?? `Roll ${c.roll_no ?? ""}`;
  const back = took.filter((c) => c.withdrew_approval);
  const rest = copies.filter((c) => !c.was);
  return (
    <section aria-label="The other copies changed" data-others-changed="" className="grid grid-cols-[minmax(0,1fr)] content-start gap-[var(--space-2)]">
      <Land on={focus}>
        <Notice tone="neem">
          <b>Changed {many(took.length, "more copy", "more copies")}, each with a new code.</b> {took.length === 1 ? "It now waits" : took.length === 2 ? "Both now wait" : `All ${took.length} now wait`} for approval
          {back.length ? `: ${and(back.map(name))} ${back.length === 1 ? "was" : "were"} approved before` : ""}.
          {rest.length ? <span className="block">{and(rest.map(name))} {rest.length === 1 ? "was" : "were"} not changed.</span> : null}
        </Notice>
      </Land>
      <p><b>{many(took.length, "copy", "copies")} changed{back.length ? `, ${back.length} of them taken back from approved` : ""}.</b></p>
      <DataTable
        label="The copies changed"
        rows={[...back, ...took.filter((c) => !c.withdrew_approval)]}
        rowKey={(c) => c.qr}
        limit={10}
        more={took.length > 10 ? { by: (c: Copy) => (c.withdrew_approval ? "Approved before" : "Waiting before"), href: () => assessmentHref(assessment) } : { page: 1, href: () => assessmentHref(assessment) }}
        columns={[
          { key: "child", label: "Child", width: "11rem", value: name },
          { key: "was", label: "Was", width: "8rem", value: (c) => c.was },
          { key: "now", label: "New code", width: "8rem", value: (c) => c.qr },
          { key: "state", label: "Now", width: "16rem", value: () => "waits", cell: (c) => <><StatusChip state={c.state === "waiting" ? "toApprove" : c.state === "printed" ? "leftScreen" : c.state} words={c.state === "waiting" ? "waits for approval" : undefined} />{c.withdrew_approval ? <span className="b-muted"> was approved</span> : null}</> },
        ]}
      />
      <p><Link href={assessmentHref(assessment)} className="btn secondary">Back to the {KIND_WORDS[kind] ?? "assessment"} to approve</Link></p>
    </section>
  );
}
