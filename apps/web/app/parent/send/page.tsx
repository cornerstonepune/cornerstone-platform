import Link from "@/components/link";
import { ParentCard, ParentFrame, ParentHead } from "@/components/parent-frame";
import { Notice } from "@/components/parts";
import { sql } from "@/lib/db";
import { parentPage } from "@/lib/parent-session";
import { sendRequest } from "./actions";
import { SendButton } from "./send-button";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const KINDS = [
  ["absence", "A child will be absent"],
  ["concern", "A concern"],
  ["grievance", "A grievance"],
] as const;

/** The page's one line under its title, for the kind chosen. */
const LINE = {
  absence: "Tell the class educator which days your child will be away.",
  concern: "Ask a question or raise a concern. The class educator answers.",
  grievance: "A formal complaint, read by the educator, the coordinator and the principal.",
} as const;

/** The only words a refusal shows (ticket item 3): the action sends a code in `?refused=`, never words. */
const REFUSED = {
  child: "Say which child will be absent: nothing was sent.",
  days: "Give the first and last day of the absence: nothing was sent.",
  words: "Write what you would like to tell us: nothing was sent.",
  failed: "That could not be sent: nothing was sent.",
} as const;

/** `?refused=` → its fixed sentence from REFUSED, or null for anything else (an own key only: "constructor" or
 *  "toString" is not a code; use `Object.hasOwn`). The address's text itself is never shown. */
function refusal(code: string | undefined): string | null {
  return code !== undefined && Object.hasOwn(REFUSED, code) ? REFUSED[code as keyof typeof REFUSED] : null;
}

// SO-parent-request, /parent/send (drawing design/wireframes/SO-parent-request.html; ADR 0145, ADR 0147 items 3, 5, 12; one kit, ADR 0213 B4):
// one form, three kinds, opened from the parent's page or a WhatsApp link. A signed-in parent only (`requireParent`).
// Server-rendered per `?kind=` (ticket items 1, 2, 4), no client state:
// - "What is it?": the three KINDS words are links (`Link`, href `/parent/send?kind=<k>`; the shown kind's link has
//   `aria-current="page"`), and the form carries the kind in `<input type="hidden" name="kind">`. No radios.
// - The grievance line shows only for a grievance; the From and To boxes (same labels, ids, names, type="date") only for
//   an absence.
// - "Which child?" (`select#f-child name="child"`, no `required`: the action refuses):
//   absence and one child → no chooser, `<input type="hidden" name="child" value={that child_id}>`;
//   absence and more → first option "Choose a child" (value ""), selected, then the children; no "The whole family";
//   concern or grievance (any number of children) → first option "The whole family" (value ""), selected, then the children.
// - The Notice (tone terracotta, alert) shows only when `refusal(q.refused)` is a sentence.
// - The Send button is `<SendButton>Send</SendButton>`.
export default async function ParentSendPage({ searchParams }: Props) {
  const q = await searchParams;
  const me = await parentPage();
  const children = await sql<{ child_id: string; first_name: string; last_name: string }[]>`select child_id, first_name, last_name from pii.parent_children(${me.id})`;
  const kind = KINDS.find(([k]) => k === q.kind)?.[0] ?? "absence";
  const refused = refusal(q.refused);
  const absence = kind === "absence";

  return (
    <ParentFrame me={me} trail={[["Messages", "/parent/messages"], ["Tell the school"]]}>
      <ParentHead title="Tell the school" line={LINE[kind]} />
      {refused ? (
        <Notice tone="terracotta" alert>
          {refused}
        </Notice>
      ) : null}
      <ParentCard title="Your message" className="max-w-180">
        <form data-block="Form" className="b-form" action={sendRequest}>
          <fieldset className="grid gap-[var(--space-1)]">
            <legend className="mb-[var(--space-1)] font-semibold">What is it?</legend>
            <ul className="grid grid-cols-3 overflow-hidden rounded-[var(--radius-control)] border border-[var(--line-control)]">
              {KINDS.map(([k, words]) => (
                <li key={k} className="border-l border-[var(--line-control)] first:border-l-0">
                  <Link
                    href={`/parent/send?kind=${k}`}
                    aria-current={k === kind ? "page" : undefined}
                    className={`flex min-h-[var(--tap)] items-center justify-center px-[var(--space-1)] text-center text-[length:var(--text-secondary)] leading-tight font-semibold no-underline ${k === kind ? "bg-[var(--ink)] text-[var(--ground)]" : "bg-[var(--ground)] text-[var(--ink)] hover:bg-[var(--surface)]"}`}
                  >
                    {words}
                  </Link>
                </li>
              ))}
            </ul>
          </fieldset>
          <input type="hidden" name="kind" value={kind} />
          {kind === "grievance" ? (
            <p className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">A grievance is a formal complaint. It is read by your child&apos;s educator, the coordinator and the principal.</p>
          ) : null}
          {absence && children.length === 1 ? (
            <input type="hidden" name="child" value={children[0].child_id} />
          ) : (
            <div className="b-field">
              <label htmlFor="f-child">Which child?</label>
              <select id="f-child" name="child" defaultValue="">
                <option value="">{absence ? "Choose a child" : "The whole family"}</option>
                {children.map((c) => (
                  <option key={c.child_id} value={c.child_id}>
                    {c.first_name} {c.last_name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {absence ? (
            <div className="grid grid-cols-2 gap-[var(--space-3)]">
              <div className="b-field">
                <label htmlFor="f-from">From</label>
                <input id="f-from" name="from" type="date" />
              </div>
              <div className="b-field">
                <label htmlFor="f-to">To</label>
                <input id="f-to" name="to" type="date" />
              </div>
            </div>
          ) : null}
          <div className="b-field">
            <label htmlFor="f-body">What would you like to tell us?</label>
            <textarea id="f-body" name="body" maxLength={2000} rows={5} />
          </div>
          <div className="flex flex-wrap items-center gap-[var(--space-3)]">
            <SendButton>Send</SendButton>
            <Link href="/parent" className="inline-flex min-h-[var(--tap)] items-center underline">
              Cancel
            </Link>
          </div>
          <p className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">The school answers you on WhatsApp, and the answer shows under Messages.</p>
        </form>
      </ParentCard>
    </ParentFrame>
  );
}
