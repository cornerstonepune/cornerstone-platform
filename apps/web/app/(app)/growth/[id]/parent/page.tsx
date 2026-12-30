// The parent report (goals/w4c-parent-report.yaml): the end of the loop. The educator has it written from the child's
// signed-off answers, reads it, and approves it in their own name; until then it is marked a draft. A report written
// before answers were signed off since says so, and is written again rather than approved.
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { EntityLink } from "@/components/entity-link";
import { Body, Notice, PageHeader } from "@/components/parts";
import { ActionButton } from "@/components/ui/action";
import { ChildTabs } from "../tabs";
import { childBar, childName } from "../child-bar";
import { requireStaff } from "@/lib/auth";
import { NotYours } from "@/components/not-yours";
import { childSection, isMine } from "@/lib/scope";
import { reachOf } from "@/lib/reach";
import { deadline } from "@/lib/deadline";
import { EngineDown, engineGet } from "@/lib/engine";
import { childHeader, staffList } from "@/lib/queries";
import { subjectOf } from "@/lib/subject";
import { approveParentReport, writeParentReport } from "../../actions";
import { PrintButton } from "../report/print-button";
import { Letter, type Note } from "./letter";
import { Refresh } from "./refresh";
import { EditForm } from "./edit-form";
import { needRight } from "@/lib/rights";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};
type Got = { note: Note | null; ready: boolean };
type Run = { status: string; error: string | null };

const WHY: Record<string, string> = {
  "409":
    "Nothing was changed: no answer has been signed off yet, this report was already approved, or it went out of date or was replaced while this page was open. Read the report below.",
  "503":
    "The writer could not be reached, or today's budget for it is spent. Nothing was changed.",
  down: "The engine is not answering. Nothing was changed.",
};

/** The run writing a report, or null when the engine cannot say. */
async function writing(run: string | undefined): Promise<Run | null> {
  if (!run || !/^[0-9a-f-]{36}$/.test(run)) return null;
  try {
    const r = await engineGet(`/runs/${run}`);
    return r.ok ? ((await r.json()) as Run) : null;
  } catch {
    return null;
  }
}

async function newest(id: string): Promise<Got | string> {
  try {
    const r = await engineGet(`/child/${id}/parent-report`);
    return r.ok
      ? ((await r.json()) as Got)
      : `The engine could not find the report (${r.status}).`;
  } catch (e) {
    return e instanceof EngineDown
      ? e.message
      : "The engine could not find the report.";
  }
}

export default async function ParentReport({ params, searchParams }: Props) {
  await needRight("children");
  const me = await requireStaff();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  if (!isMine(await reachOf(me), await deadline(childSection(id)))) return <NotYours what="This child's class" />;
  const q = await searchParams;
  const [child, got, staff, run] = await deadline(
    Promise.all([
      childHeader(id, me.email),
      newest(id),
      staffList(),
      writing(q.writing),
    ]),
  );
  if (!child) notFound();
  const name = child.first_name;
  const who = <EntityLink kind="child" id={id}>{name}</EntityLink>;
  const note = typeof got === "string" ? null : got.note;
  const approver = note?.approved_by
    ? (staff.find((s) => s.email === note.approved_by)?.name ?? null)
    : null;
  // the subject the letter heads with: that of the skill sets it is about (skill_set → topic → subject)
  const f = note?.facts;
  const subject = f
    ? await deadline(subjectOf([...f.can_do, ...f.nearly, ...f.improving, ...(f.next ? [f.next] : [])].map((s) => s.id)))
    : "";

  const bar = await childBar(child, me);
  return (
    <>
      <div className="print:hidden">
        <PageHeader
          stage={`Children · parent report · ${child.section}`}
          title={childName(child)}
          heading={<EntityLink kind="child" id={id}>{childName(child)}</EntityLink>}
          sub="Written from signed-off answers, then approved by an educator before a parent reads it."
        />
      </div>
      <Body>
        <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
          {typeof got !== "string" && got.ready ? (
            <form action={writeParentReport}>
              <input type="hidden" name="child_id" value={id} />
              <ActionButton kind="make" primary={!note}>
                {note ? "Write it again" : "Write the report"}
              </ActionButton>
            </form>
          ) : null}
          {note && !note.approved_by && !note.stale ? (
            <form action={approveParentReport}>
              <input type="hidden" name="child_id" value={id} />
              <input type="hidden" name="note_id" value={note.id} />
              <ActionButton kind="sign" primary>
                <span>Approve for <EntityLink kind="child" id={id} inside>{name}</EntityLink>&apos;s parents</span>
              </ActionButton>
            </form>
          ) : null}
          {note && !note.approved_by && !note.stale && !q.edit ? (
            <Link href={`/growth/${id}/parent?edit=1`} className="chip">
              Edit the words
            </Link>
          ) : null}
          {/* an out-of-date report is written again before anyone prints it for a parent */}
          {note && !note.stale ? <PrintButton /> : null}
          {bar.note}
          {bar.links}
        </div>
        {/* the buttons, then the tabs: the order of every other tab, so changing tabs moves nothing */}
        <div className="mb-4 print:hidden">
          <ChildTabs id={id} current="parent" />{/* the report's state is said on this page itself, once */}
        </div>
        {bar.banner ? <div className="mb-4">{bar.banner}</div> : null}
        <div className="print:hidden">
          {typeof got === "string" ? (
            <Notice tone="terracotta">{got}</Notice>
          ) : null}
          {typeof got !== "string" && !got.ready ? (
            <Notice tone="terracotta">
              The report&apos;s writer has not passed its check yet, so nothing can be written until it does.
            </Notice>
          ) : null}
          {q.error ? (
            <Notice tone="terracotta">
              {WHY[q.error] ?? `The engine said no (${q.error}).`}
            </Notice>
          ) : null}
          {run?.status === "running" ? (
            <Notice tone="neem">
              <Refresh />
              Being written, then checked against {who}&apos;s answers and read
              against them. This page updates itself; it takes a minute or two.
            </Notice>
          ) : null}
          {run?.status === "ok" ? (
            <Notice tone="neem">
              Written and checked against {who}&apos;s answers. Read it, then
              approve it.
            </Notice>
          ) : null}
          {run?.status === "error" ? (
            <Notice tone="terracotta">
              The report was not kept: {run.error}. Nothing was changed; write
              it again.
            </Notice>
          ) : null}
          {q.problems ? (
            <Notice tone="terracotta">
              Not saved. These words say what {who}&apos;s answers do not:{" "}
              {q.problems.replaceAll("[child]", name)}
            </Notice>
          ) : null}
          {q.edited ? (
            <Notice tone="neem">
              Your version is saved and is now the report. Read it once more,
              then approve it.
            </Notice>
          ) : null}
          {q.approved ? (
            <Notice tone="neem">
              Approved in your name. It is ready for {who}&apos;s parents.
            </Notice>
          ) : null}
          {note?.stale ? (
            <Notice tone="terracotta">
              What this report rests on has changed since it was written
              (answers of {who}&apos;s signed off since, or how the school
              counts them), so it is out of date and is not printed. Write it
              again
              {note.approved_by
                ? ", and approve the new one"
                : " before approving"}
              .
            </Notice>
          ) : null}
        </div>
        {note && q.edit && !note.approved_by && !note.stale ? (
          <EditForm note={note} name={name} id={id} />
        ) : note ? (
          <Letter
            note={note}
            name={name}
            section={child.section}
            band={child.band}
            subject={subject}
            approver={approver}
          />
        ) : typeof got !== "string" ? (
          <p className="text-[length:var(--text-label)] text-basalt/70">
            No report has been written for {who} yet.
          </p>
        ) : null}
      </Body>
    </>
  );
}
