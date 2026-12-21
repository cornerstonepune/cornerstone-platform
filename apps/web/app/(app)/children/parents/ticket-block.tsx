// A ticket's own part of the parents' desk (ADR 0233), split from page.tsx: the school's ticket types and role words, the open ticket's level,
// deadline, type and level controls and its story, and the window a parent's form opens in. Built only from the kit.
import type { ReactNode } from "react";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { sql } from "@/lib/db";
import { Icon } from "@/lib/icons";
import { school } from "@/lib/queries-coordinator";
import { dueWords, levelState, levelWords, storyWords, ticketStory, type Ticket } from "@/lib/tickets";
import { answerForm, closeLostTicket, setTicketLevel, setTicketType } from "./actions";

export type TType = { code: string; group_label: string; label: string };
/** The active ticket types in the school's order (Setup › Tickets), for the Type choice and the story's words. */
export async function ticketTypes(): Promise<TType[]> {
  return sql<TType[]>`select code, group_label, label from ticket_type where tenant_id = ${school()} and active order by ord, code`;
}
/** role code → the school's words ("head" → "Head"), for the Owner column. */
export async function roleWords(): Promise<Map<string, string>> {
  const rows = await sql<{ code: string; label: string }[]>`select code, label from role where tenant_id = ${school()}`;
  return new Map(rows.map((r) => [r.code, r.label]));
}

const when = (at: Date, zone: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return `${p.day}-${p.month}-${p.year} ${p.hour}:${p.minute}`;
};

/** A ticket's level, deadline, type and level controls and its story, newest first (the part of the open ticket the school's levels give it).
 *  `back`: where the forms return to (`?t=`). Lowering a level asks its reason; the database refuses without one. */
export function ticketBlock(tk: Ticket, story: Awaited<ReturnType<typeof ticketStory>>, types: TType[], back: string, zone: string, now: number): ReactNode {
  const due = dueWords(tk, now);
  const typeNames = new Map(types.map((x) => [x.code, x.label]));
  const lines = storyWords(story, typeNames, tk.source);
  const groups = [...new Set(types.map((x) => x.group_label))];
  const open = tk.state === "open";
  const field = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
  return (
    <section aria-label="This ticket" data-ticket={tk.id} className="grid gap-[var(--space-2)]">
      <p className="m-0 flex flex-wrap items-center gap-[var(--space-1)] text-[length:var(--text-label)]">
        <StatusChip state={levelState(tk.level)} words={levelWords(tk.level, tk.level_label)} compact />
        <span className={due.late ? "whitespace-nowrap font-semibold text-[var(--state-late)]" : "whitespace-nowrap"}>{open ? `Due: ${due.words}` : "Closed"}</span>
        <span className="text-[color:var(--ink-muted)]">Opened {when(tk.opened_at, zone)}</span>
      </p>
      {open ? (
        <>
          <form action={setTicketType} className="flex flex-wrap items-end gap-[var(--space-2)]">
            <input type="hidden" name="t" value={back} />
            <input type="hidden" name="ticket" value={tk.id} />
            <div className="b-field">
              <label htmlFor="ticket-type">Type</label>
              <select id="ticket-type" name="type" className="select" defaultValue={tk.type_code ?? ""}>
                {tk.type_code ? null : <option value="">Not sorted yet</option>}
                {groups.map((g) => (
                  <optgroup key={g} label={g}>
                    {types.filter((x) => x.group_label === g).map((x) => (
                      <option key={x.code} value={x.code}>
                        {x.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <Button type="submit" variant="outline">
              <Icon name="confirm" size={16} />
              Set the type
            </Button>
          </form>
          <div className="flex flex-wrap items-end gap-[var(--space-2)]">
            <form action={setTicketLevel}>
              <input type="hidden" name="t" value={back} />
              <input type="hidden" name="ticket" value={tk.id} />
              <input type="hidden" name="level" value={Math.min(4, tk.level + 1)} />
              <Button type="submit" variant="outline" disabled={tk.level >= 4}>
                <Icon name="rise" size={16} />
                Level up
              </Button>
            </form>
            <form action={setTicketLevel} className="flex flex-wrap items-end gap-[var(--space-2)]">
              <input type="hidden" name="t" value={back} />
              <input type="hidden" name="ticket" value={tk.id} />
              <input type="hidden" name="level" value={Math.max(1, tk.level - 1)} />
              <div className="b-field">
                <label htmlFor="level-why">Why the level goes down</label>
                <input id="level-why" name="note" maxLength={300} className={field} />
              </div>
              <Button type="submit" variant="outline" disabled={tk.level <= 1}>
                <Icon name="fall" size={16} />
                Level down
              </Button>
            </form>
          </div>
        </>
      ) : null}
      <h3 className="m-0 text-[length:var(--text-title-small)] font-semibold">Story</h3>
      <ol className="m-0 grid list-none gap-[var(--space-1)] p-0" data-story>
        {lines.map((l, i) => (
          <li key={i} className="flex flex-wrap gap-x-[var(--space-3)] text-[length:var(--text-label)]">
            <time className="num whitespace-nowrap text-[color:var(--ink-muted)]">{when(l.at, zone)}</time>
            <span className={l.off ? "text-[var(--state-late)]" : undefined}>{l.words}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** A parent's form, opened: it has no chat to answer here, so its level, type and story (the office answers a form from the requests). */
/** What a parent's form said (ADR 0273), read through `pii.ticket_form` (only for a ticket this person sees; each named child's read
 *  logged): the words, the child, the days of an absence, the files without their bytes, and the answer once given. */
type FormSaid = {
  body: string;
  child_name: string | null;
  grade_code: string | null;
  section: string | null;
  parent_first_name: string | null;
  absent_from: string | null;
  absent_to: string | null;
  answer: string | null;
  answered_by: string | null;
  files: { id: string; kind: "voice" | "photo" | "file"; name: string; mime: string; size: number }[];
};

const PLACEHOLDER = new Set(["(a voice note)", "(a photo or file)"]);

/** A parent's form opened from the queue: what they sent (words, voice notes to play, photos to see, files to open), who it is about,
 *  then the answer box (the answer goes to the parent's Messages page and closes the ticket), then the ticket's level, type and story. */
export async function formPanel(tk: Ticket, names: Map<string, string>, zone: string, closeHref: string, types: TType[], now: number) {
  const [story, [said]] = await Promise.all([
    ticketStory(tk.id),
    sql<FormSaid[]>`select body, child_name, grade_code, section, parent_first_name, absent_from::text, absent_to::text, answer, answered_by, files from pii.ticket_form(${tk.id}::uuid)`,
  ]);
  const klass = tk.class_label ? (names.get(tk.class_label) ?? "") : "";
  const file = (f: FormSaid["files"][number], save = false) => `/children/parents/file?t=${tk.id}&f=${f.id}${save ? "&save=1" : ""}`;
  const about = said ? [said.child_name ? `${said.child_name}${said.grade_code ? ` (${klass || said.grade_code})` : ""}` : "No one child", said.parent_first_name ? `from ${said.parent_first_name}` : null].filter(Boolean).join(" · ") : "";
  return {
    key: `ticket:${tk.id}`,
    kind: "note" as const,
    title: `A parent's form${tk.type_label ? ` · ${tk.type_label}` : ""}`,
    closeHref,
    tabs: [
      {
        key: "ticket",
        label: "Ticket",
        body: (
          <div className="grid gap-[var(--space-3)]">
            <p className="m-0 text-[length:var(--text-label)] text-[color:var(--ink-muted)]">
              {about || (klass ? `${klass} · ` : "")}
              {said?.absent_from ? ` · away ${said.absent_from === said.absent_to ? said.absent_from : `${said.absent_from} to ${said.absent_to}`}` : ""}
            </p>
            {said ? (
              <div data-form-said className="grid gap-[var(--space-2)] rounded-[var(--radius-control)] bg-[var(--surface)] p-[var(--space-3)]">
                {PLACEHOLDER.has(said.body) ? null : <p className="m-0 whitespace-pre-wrap">{said.body}</p>}
                {said.files.map((f) =>
                  f.kind === "voice" ? (
                    <audio key={f.id} controls preload="metadata" src={file(f)} className="w-full" aria-label="The parent's voice note" />
                  ) : f.mime.startsWith("image/") && f.mime !== "image/heic" ? (
                    <a key={f.id} href={file(f)} target="_blank" rel="noreferrer" className="block w-fit">
                      {/* eslint-disable-next-line @next/next/no-img-element -- a parent's photo, served privately */}
                      <img src={file(f)} alt={`Photo the parent sent: ${f.name}`} className="max-h-60 max-w-full border border-[var(--line)] object-contain" />
                    </a>
                  ) : (
                    <a key={f.id} href={file(f, true)} className="inline-flex min-h-[var(--tap)] items-center gap-[var(--space-1)] underline">
                      <Icon name="details" size={16} />
                      {f.name}
                    </a>
                  ),
                )}
              </div>
            ) : null}
            {said?.answer ? (
              <p className="m-0">
                <b>Answered{said.answered_by ? ` by ${said.answered_by}` : ""}:</b> {said.answer}
              </p>
            ) : said && tk.state === "open" ? (
              <form action={answerForm} className="grid gap-[var(--space-2)]">
                <input type="hidden" name="t" value={tk.id} />
                <input type="hidden" name="ticket" value={tk.id} />
                <div className="b-field">
                  <label htmlFor="form-answer">Your answer (the parent sees it under Messages)</label>
                  <textarea id="form-answer" name="answer" required maxLength={2000} rows={3} />
                </div>
                <Button type="submit" className="w-fit">
                  <Icon name="send" size={16} />
                  Answer and close
                </Button>
              </form>
            ) : null}
            {ticketBlock(tk, story, types, tk.id, zone, now)}
          </div>
        ),
      },
    ],
  };
}

/** An open WhatsApp ticket whose chat the desk no longer lists (deleted or moved in Chatwoot): what is known, its story, and Close
 *  with a reason (`ticket_close`). Nothing can be sent: there is no chat to send into. */
export async function lostPanel(tk: Ticket, names: Map<string, string>, zone: string, closeHref: string, types: TType[], now: number) {
  const story = await ticketStory(tk.id);
  const klass = tk.class_label ? (names.get(tk.class_label) ?? "") : "";
  return {
    key: `ticket:${tk.id}`,
    kind: "note" as const,
    title: `A parent's WhatsApp chat${tk.type_label ? ` · ${tk.type_label}` : ""}`,
    closeHref,
    tabs: [
      {
        key: "ticket",
        label: "Ticket",
        body: (
          <div className="grid gap-[var(--space-3)]">
            <p className="m-0 text-[length:var(--text-label)] text-[color:var(--ink-muted)]">
              {klass ? `${klass} · ` : ""}This chat is no longer on the school&apos;s WhatsApp desk: it was deleted or moved in Chatwoot, so it cannot be answered from here. If the parent was answered there, close the ticket and say so.
            </p>
            <form action={closeLostTicket} className="flex flex-wrap items-end gap-[var(--space-2)]">
              <input type="hidden" name="t" value={tk.id} />
              <input type="hidden" name="ticket" value={tk.id} />
              <div className="b-field">
                <label htmlFor="close-why">Why it closes</label>
                <input id="close-why" name="note" required maxLength={300} className="min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]" />
              </div>
              <Button type="submit" variant="outline">
                <Icon name="confirm" size={16} />
                Close the ticket
              </Button>
            </form>
            {ticketBlock(tk, story, types, tk.id, zone, now)}
          </div>
        ),
      },
    ],
  };
}
