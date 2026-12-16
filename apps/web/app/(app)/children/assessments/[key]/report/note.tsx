import { Card } from "@/components/cards";
import { EmptyState } from "@/components/empty-state";
import { Refresh } from "@/components/refresh";
import { StatusChip } from "@/components/status-chip";
import { Notice } from "@/components/parts";
import { Button } from "@/components/ui/button";
import { HEADS, PARTS, WHY, type Got } from "@/lib/assessment-note";
import { paperHref } from "@/lib/assessment-ui";
import { dateWords } from "@/lib/week";
import { approveNote, writeNote } from "./note-actions";
import { NotePart } from "./note-part";

/** When a note was signed, in the school's own time (the database keeps UTC): ", 9 Dec 2026 17:42". */
const signedAt = (at: string | null, zone: string) => {
  if (!at) return "";
  const t = new Date(at).toLocaleString("en-CA", { timeZone: zone, hour12: false });
  return `, ${dateWords(t.slice(0, 10))} ${t.slice(12, 17)}`;
};

/** The note for the parent, first on a child's report (ADR 0182 item 4): three parts of bullets, the child's name put in for [child] here, from pii,
 *  so no model ever saw it. A draft until one educator, having read it here, signs it (ADR 0196): their name, the time and these exact words. */
export function AssessmentNote({
  got, name, child, keyOf, roll, run, error, approvedBy, zone,
}: {
  got: Got | string;
  name: string;
  child: string;
  keyOf: string;
  roll: string;
  run: { status: string; error: string | null } | null;
  error?: string;
  /** the approver's name, where the staff list holds it */
  approvedBy: string | null;
  /** the school's clock (config `school.time_zone`, lib/school-clock.ts) */
  zone: string;
}) {
  const put = (t: string) => t.replaceAll("[child]", name);
  const ids = (note?: string) => (
    <>
      <input type="hidden" name="key" value={keyOf} />
      <input type="hidden" name="child_id" value={child} />
      <input type="hidden" name="roll" value={roll} />
      {note ? <input type="hidden" name="note_id" value={note} /> : null}
    </>
  );
  const note = typeof got === "string" ? null : got.note;
  const writer = (words: string) => (
    <form action={writeNote}>
      {ids()}
      <Button type="submit" icon="send">{words}</Button>
    </form>
  );
  return (
    <Card as="section" data-note="" aria-label="Note for the parent" className="grid gap-[var(--space-3)]">
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
        <h3>Note for the parent</h3>
        {note ? (
          note.approved_by ? (
            <span data-note-approved><StatusChip state="approved" words={`Signed by ${approvedBy ?? note.approved_by}${signedAt(note.approved_at, zone)}`} /></span>
          ) : (
            <span data-note-draft><StatusChip state="toApprove" words="Draft until signed" /></span>
          )
        ) : null}
      </div>
      <p className="b-muted">Written from {name}&apos;s own answers on this paper, held to them. Change a word, or ask for a part to be said differently. Then read the whole report and sign it at the bottom: your name goes on these exact words, and nothing else reaches a parent.</p>
      {run?.status === "running" ? (
        <Notice tone="neem">
          <Refresh />
          Being written and checked against {name}&apos;s answers. This page updates itself; it takes a minute or two.
        </Notice>
      ) : null}
      {run?.status === "error" ? <Notice tone="bamboo">The note was not kept: {run.error}. Nothing was changed; write it again.</Notice> : null}
      {error ? <Notice tone="bamboo">{WHY[error] ?? `The engine said no (${error}).`}</Notice> : null}
      {typeof got === "string" ? <Notice tone="bamboo">{got}</Notice> : null}
      {typeof got !== "string" && !note ? (
        !got.signedOff ? (
          <EmptyState next={{ href: paperHref(keyOf, roll), label: "Check this paper" }}>No answer of {name}&apos;s is signed off yet, so there is nothing to write from.</EmptyState>
        ) : !got.ready ? (
          <EmptyState>The note&apos;s writer has not passed its check yet (engine eval assessment_note), so nothing can be written until it does.</EmptyState>
        ) : (
          <EmptyState action={writer("Write the note")}>No note has been written for {name} yet.</EmptyState>
        )
      ) : null}
      {note?.out_of_date ? (
        <Notice tone="bamboo">
          {name}&apos;s answers have changed since this was written, so it cannot be signed as it stands. Write it again.
        </Notice>
      ) : null}
      {note ? (
        <>
          <div className="grid gap-[var(--space-3)] md:grid-cols-3">
            {PARTS.map((part) => (
              <NotePart
                key={part}
                part={part}
                head={HEADS(name)[part]}
                bullets={note.words[part].map(put)}
                name={name}
                keyOf={keyOf}
                child={child}
                note={note.id}
                editable={!note.approved_by && !note.out_of_date}
              />
            ))}
          </div>
          {note.approved_by || note.out_of_date ? (
            <div className="flex flex-wrap items-center gap-[var(--space-2)]">
              {note.approved_by ? (
                <span className="b-caption" data-note-signature>
                  Version {note.version} of this note, signed as written. A change now is a new version, which needs its own signature.
                </span>
              ) : null}
              {note.out_of_date ? writer("Write it again") : null}
            </div>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}

/** Signing the note (ADR 0196), in one fixed place: the bar at the foot of the child's report, after every question has been read
 *  (Nimish, 16 Dec 2026: "either it should be on the top or bottom"). Shown only for a draft that is current; never on a parent's page. */
export function NoteSign({ keyOf, child, roll, note, sha, name }: { keyOf: string; child: string; roll: string; note: string; sha: string; name: string }) {
  return (
    <form action={approveNote} data-note-sign className="ar-sign">
      <input type="hidden" name="key" value={keyOf} />
      <input type="hidden" name="child_id" value={child} />
      <input type="hidden" name="roll" value={roll} />
      <input type="hidden" name="note_id" value={note} />
      <input type="hidden" name="sha" value={sha} />
      <StatusChip state="toApprove" words="Note is a draft" />
      <label className="flex items-center gap-[var(--space-2)]">
        <input type="checkbox" name="read" value="yes" required data-note-read />
        I have read every line of this note, and it goes to {name}&apos;s parents in my name.
      </label>
      <Button type="submit" icon="confirm">Sign this note</Button>
    </form>
  );
}
