// The queue of Parent questions as a list a person reads like an inbox (DESIGN.md §0 rule 13): each row its subject's tile, who wrote, what
// they said and its chips; when the reply is due; who replies; and the one thing to press.
import { CueRow, Fact, ticketCue } from "@/components/cue";
import { DataTable } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { GradeChip } from "@/components/grade-chip";
import Link from "@/components/link";
import { StatusChip } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import { gradeOfLabel } from "@/lib/ticket-words";
import { dueWords, levelState, levelWords } from "@/lib/tickets";
import type { Column } from "@/lib/ux-rules";
import type { QRow } from "./queue-rows";

export type Reply = { words: string; mine: boolean };
type Props = {
  rows: readonly QRow[];
  names: ReadonlyMap<string, string>;
  now: number;
  reply: (r: QRow) => Reply;
  /** The address that opens a row's chat, keeping the list as it is. */
  open: (r: QRow) => string;
  selected: (r: QRow) => boolean;
  /** The list holds waiting and answered rows together, so each says which it is. */
  mixed: boolean;
  /** A chat is open over the list and already says the last message. */
  quiet: boolean;
};

const who = (r: QRow) => [r.who, r.child].filter(Boolean).join(" · ");
/** The desk keeps the first 80 letters of a chat's last message (engine desk/inbox.py LAST_CHARS): a cut one ends at a whole word and says it goes on. */
const CUT = 80;
const whole = (s: string) => (s.length < CUT ? s : `${s.slice(0, CUT).replace(/\s+\S*$/, "")} …`);
const last = (r: QRow) => `${r.last_from === "school" ? "You: " : r.last_from === "note" ? "Note: " : ""}${r.id ? whole(r.last) : r.last}`;

/** When the school must answer by: red once it has passed, quiet while there is time; a chat that is no ticket has no deadline. */
function Due({ r, now }: { r: QRow; now: number }) {
  if (r.state !== "waiting") return <StatusChip state="answered" compact />;
  if (!r.ticket) return <>—</>;
  const d = dueWords(r.ticket, now);
  return (
    <span data-due={d.late ? "late" : "ok"} className="whitespace-nowrap">
      {d.late ? <StatusChip state="overdue" words={d.words} compact /> : <Fact icon="late">{d.words}</Fact>}
    </span>
  );
}

export function QueueTable({ rows, names, now, reply, open, selected, mixed, quiet }: Props) {
  const columns: Column<QRow>[] = [
    {
      key: "from",
      label: "Question",
      keep: true,
      line: true,
      value: who,
      cell: (r) => (
        <CueRow
          cue={ticketCue(r.ticket?.type_code)}
          title={
            <Link href={open(r)}>
              <EntityLink kind="ticket" id={r.id ? String(r.id) : (r.ticket?.id ?? null)} inside>
                {who(r)}
              </EntityLink>
            </Link>
          }
        >
          {quiet ? null : (
            <span data-said className="b-said">
              {last(r)}
            </span>
          )}
          {r.ticket ? <StatusChip state={levelState(r.ticket.level)} words={levelWords(r.ticket.level, r.ticket.level_label)} compact /> : null}
          {mixed && r.state === "waiting" ? <StatusChip state="waitingOnUs" compact /> : null}
          {r.ticket ? <span className="b-fact">{r.ticket.type_label ?? "Not sorted yet"}</span> : null}
          {r.labels.length ? r.labels.filter((l) => names.get(l) && names.size > 1).map((l) => <GradeChip key={l} grade={gradeOfLabel(l)} label={names.get(l)!} />) : <StatusChip state="noClassYet" compact />}
        </CueRow>
      ),
    },
    { key: "due", label: "Reply due", keep: true, status: true, width: "10rem", value: (r) => (r.ticket ? dueWords(r.ticket, now).words : "—"), cell: (r) => <Due r={r} now={now} /> },
    {
      key: "owner",
      label: "Who replies",
      keep: true,
      width: "11rem",
      value: (r) => reply(r).words,
      cell: (r) => {
        const x = reply(r);
        return (
          <span className={x.mine ? "font-semibold text-[var(--action)]" : "text-[var(--ink-muted)]"} data-who-replies={x.mine ? "me" : "other"}>
            {x.words}
          </span>
        );
      },
    },
  ];
  return (
    <DataTable
      label="Parents' tickets"
      columns={columns}
      rows={rows}
      rowKey={(r) => (r.id ? String(r.id) : `ticket-${r.ticket?.id}`)}
      limit={rows.length}
      tone={() => undefined}
      tableClass="b-cuelist"
      wide
      selected={selected}
      extras={{ attrs: (r): Record<string, string> => (selected(r) ? { "aria-current": "true" } : {}) }}
      actions={(r) =>
        r.state === "waiting" && reply(r).mine ? (
          <ActionLink kind="send" small icon="tickets" href={open(r)}>
            Reply
          </ActionLink>
        ) : null
      }
      actionsWidth="8rem"
    />
  );
}
