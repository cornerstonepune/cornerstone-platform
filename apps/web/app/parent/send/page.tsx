import Link from "@/components/link";
import { BareFrame } from "@/components/app-frame";
import { Notice } from "@/components/parts";
import { sql } from "@/lib/db";
import { requireParent } from "@/lib/parent-session";
import { sendRequest } from "./actions";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const KINDS = [
  ["absence", "A child will be absent"],
  ["concern", "A concern"],
  ["grievance", "A grievance"],
] as const;

// SO-parent-request, /parent/send (drawing design/wireframes/SO-parent-request.html; ADR 0145, ADR 0147 items 3, 5, 12):
// one form, three kinds, opened from the parent's page or a WhatsApp link. A signed-in parent only (`requireParent`).
export default async function ParentSendPage({ searchParams }: Props) {
  const q = await searchParams;
  const me = await requireParent();
  const children = await sql<{ child_id: string; first_name: string; last_name: string }[]>`select child_id, first_name, last_name from pii.parent_children(${me.id})`;
  const kind = KINDS.some(([k]) => k === q.kind) ? q.kind : "absence";

  return (
    <BareFrame>
      <h1 className="text-[length:var(--text-title-page)] leading-tight">Tell the school</h1>
      {q.refused ? (
        <Notice tone="terracotta" alert>
          {q.refused}
        </Notice>
      ) : null}
      <form data-block="Form" className="b-form" action={sendRequest}>
        <fieldset>
          <legend>What is it?</legend>
          {KINDS.map(([k, words]) => (
            <div key={k}>
              <label>
                <input type="radio" name="kind" value={k} defaultChecked={k === kind} /> {words}
              </label>
            </div>
          ))}
        </fieldset>
        <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]">A grievance is a formal complaint. It is read by your child&apos;s educator, the coordinator and the principal.</p>
        <div className="b-field">
          <label htmlFor="f-child">Which child?</label>
          <select id="f-child" name="child" defaultValue={children.length === 1 ? children[0].child_id : ""}>
            {children.map((c) => (
              <option key={c.child_id} value={c.child_id}>
                {c.first_name} {c.last_name}
              </option>
            ))}
            <option value="">The whole family</option>
          </select>
        </div>
        <div className="b-field">
          <label htmlFor="f-from">From</label>
          <input id="f-from" name="from" type="date" />
        </div>
        <div className="b-field">
          <label htmlFor="f-to">To</label>
          <input id="f-to" name="to" type="date" />
        </div>
        <div className="b-field">
          <label htmlFor="f-body">What would you like to tell us?</label>
          <textarea id="f-body" name="body" maxLength={2000} rows={5} />
        </div>
        <div>
          <button className="b-btn b-btn-main" type="submit" data-press data-main="">
            Send
          </button>{" "}
          <Link href="/parent" className="underline">
            Cancel
          </Link>
        </div>
      </form>
    </BareFrame>
  );
}
