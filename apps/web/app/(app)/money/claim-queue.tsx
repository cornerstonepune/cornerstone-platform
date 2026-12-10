import type { ReactNode } from "react";
import { DataTable } from "@/components/data-table";
import PlaceLink from "@/components/place-link";
import { Screen } from "@/components/app-frame";
import { DetailPanel, parseOpen, type Opened } from "@/components/detail-panel";
import { EmptyState } from "@/components/empty-state";
import { KeyValue } from "@/components/key-value";
import type { Arrived } from "@/lib/arrived-words";
import { rupees, type Waiting } from "@/lib/money-format";
import { QUEUES, dayWords, queueAt, type Got, type Queue } from "@/lib/money-queue";
import type { Column } from "@/lib/ux-rules";
import { arrivedPanel } from "./arrived-panel";
import { StatusChip } from "@/components/status-chip";
import { BillPicture } from "./bill-picture";

// A queue of claims waiting on this person (CP-80): To approve and To pay are this one screen with two kinds of work. The list is one grid, oldest first, that
// scrolls and never pages (ADR 0213 item 12);
// a claim opens in the detail panel with its bill large; the page that decides it hands over what to do (`work`), and what comes next is its server action's.
export type Q = { open?: string; page?: string; did?: string; said?: string; tab?: string };
export type Work = { actions: ReactNode };

const COPY = {
  approve: { title: "To approve", purpose: "Claims at your campus, oldest first. Approve or send back.", waiting: "waiting for you" },
  pay: { title: "To pay", purpose: "Approved claims, oldest first. Mark each one when paid.", waiting: "to pay" },
} as const;
const DID: Record<string, string> = { approved: "Approved.", sent_back: "Sent back.", paid: "Marked paid." };

/** The panel of an open claim: under the title the amount large and what the person does with it, then what it was for and the bill large. */
function opened(c: Waiting, queue: Queue, work: Work, arrived: Got<Arrived> | null | undefined, tab: string | undefined): Opened {
  const got = arrivedPanel(c.id, arrived);
  const rows = [
    { label: "Date", value: dayWords(c.spent_on) },
    { label: "For", value: c.category },
    { label: "Campus", value: c.campus },
    ...(c.note ? [{ label: "Note", value: <span className="[overflow-wrap:anywhere]">{c.note}</span> }] : []),
  ];
  return {
    key: `claim:${c.id}`,
    kind: "note",
    title: c.vendor,
    line: `Filed by ${c.claimant}`,
    closeHref: queueAt(queue, {}),
    lead: (
      <p className="b-num text-[length:var(--text-title-page)] font-semibold leading-tight [overflow-wrap:anywhere]" data-claim-amount>
        {rupees(c.amount)}
      </p>
    ),
    actions: (
      <>
        {work.actions}
        {got.actions}
      </>
    ),
    tab,
    tabs: [
      {
        key: "claim",
        label: "The claim",
        body: (
          <div className="grid gap-[var(--space-3)]" data-claim-open={c.id}>
            <KeyValue rows={rows} />
            <BillPicture id={c.id} has={c.has_bill} />
            {c.has_bill ? (
              <a href={`/money/bill/${c.id}`} target="_blank" rel="noreferrer" className="btn tertiary -ml-[var(--space-2)] w-fit">
                Open the bill
              </a>
            ) : null}
          </div>
        ),
      },
      ...(got.tab ? [got.tab] : []),
    ],
  };
}

/** `arrived`: what the engine says arrived against the open claim, for a keeper of its campus (the page asks, as only it knows who is signed in). */
export function ClaimQueue({ queue, claims, q, work, arrived }: { queue: Queue; claims: readonly Waiting[]; q: Q; work: (c: Waiting, next: string) => Work; arrived?: Got<Arrived> | null }) {
  const copy = COPY[queue];
  const chosen = parseOpen(q.open);
  const at = chosen?.kind === "claim" ? claims.findIndex((c) => c.id === chosen.id) : -1;
  const open = at >= 0 ? claims[at] : null;
  // the claim that follows the open one (the first other, from the last): what the server action opens when this one is decided
  const next = open ? (claims[at + 1] ?? claims.find((c) => c.id !== open.id))?.id ?? "" : "";
  const did = DID[q.did ?? ""];
  const columns: Column<Waiting>[] = [
    // whether the bill came with it; the bill itself is large in the panel, where it is judged
    {
      key: "bill", width: "7rem", label: "Bill", keep: true, value: (c) => (c.has_bill ? "Attached" : "No bill"),
      cell: (c) => <span data-bill={c.has_bill ? "attached" : "none"}><StatusChip state={c.has_bill ? "done" : "waiting"} words={c.has_bill ? "Attached" : "No bill"} compact /></span>,
    },
    {
      key: "vendor", width: "16rem", label: "Paid to", keep: true, value: (c) => c.vendor,
      cell: (c) => (
        <PlaceLink href={queueAt(queue, { open: c.id })} scroll={false} data-open-key={`claim:${c.id}`} aria-controls={c.id === open?.id ? "detail-panel" : undefined} className="[overflow-wrap:anywhere]">
          {c.vendor}
        </PlaceLink>
      ),
    },
    { key: "filed", label: "Filed by", keep: true, value: (c) => `${c.claimant} · ${dayWords(c.spent_on)}` },
    { key: "amount", width: "10rem", label: "Amount", keep: true, num: true, lead: true, value: (c) => rupees(c.amount), cell: (c) => <span data-claim-amount>{rupees(c.amount)}</span> },
  ];
  return (
    <Screen
      stage="Money"
      title={copy.title}
      purpose={copy.purpose}
      next={{ href: "/money", label: "My claims" }}
      panel={!claims.length && !open ? undefined : <DetailPanel open={open ? opened(open, queue, work(open, next), arrived, q.tab) : null} summary={{ title: copy.title, stats: claims.length ? [{ id: "waiting", n: claims.length, line: copy.waiting }] : [] }} />}
    >
      {did ? (
        <p role="status" className="font-semibold" data-said="done">
          {did} {claims.length ? `${claims.length} ${copy.waiting}.` : ""}
        </p>
      ) : null}
      {q.said ? (
        <p role="alert" className="font-semibold text-[var(--state-late)]" data-said="refused">
          {q.said.slice(0, 300)}
        </p>
      ) : null}
      {claims.length ? (
        <section aria-label={copy.title} className="grid min-w-0 gap-[var(--space-2)]" data-claim-list>
          <DataTable
            label={copy.title}
            columns={columns}
            rows={claims}
            rowKey={(c) => c.id}
            limit={claims.length}
            more={{ page: 1, href: () => queueAt(queue, {}) }}
            selected={(c) => c.id === open?.id}
            extras={{ attrs: (c) => ({ "data-claim-row": c.id }) }}
          />
        </section>
      ) : (
        <EmptyState>{QUEUES[queue].empty}</EmptyState>
      )}
    </Screen>
  );
}
