"use client";

import { Suspense, use } from "react";
import { useWalk, type FrameSection } from "./walk";

// The menu's counts (rail.tsx draws them on its lines and tabs): what waits today, parents' tickets, work.

/** The count is the link's description, not its name: the badge is drawn in the link, its words sit beside it (aria-describedby, on a span
 *  that is always there, so the reference never dangles). It arrives after the page (`useWalk().waiting`). */
export function Count({ id }: { id: string }) {
  return (
    <>
      <Suspense fallback={null}>
        <Badge />
      </Suspense>
      <span id={id} className="sr-only">
        <Suspense fallback={null}>
          <Words />
        </Suspense>
      </span>
    </>
  );
}

function Badge() {
  const n = use(useWalk().waiting);
  if (!n) return null;
  return (
    <span data-testid="waiting" data-count="Today" aria-hidden="true" className="rail-count ml-auto rounded-[var(--radius-pill)] bg-[var(--action-soft)] px-[var(--space-1)] text-[length:var(--text-label)] font-normal text-[var(--action-soft-ink)] tabular-nums">
      {n.toLocaleString("en-IN")}
    </span>
  );
}

/** The number on an icon is drawn from `data-n`, never written as text in the link: written, it is part of the words a person sees there
 *  ("14 Messages") that the link's name leaves out (WCAG 2.5.3). Its words are the link's description. */
const DRAWN = "before:content-[attr(data-n)]";

/** What waits on the person in Parents' tickets (ADR 0236), on the line (or tab) that holds the ticket queue: a count, red when any of
 *  it is late; its words in an element the link names as its description. Nothing while nothing waits. */
const TICKETS = "/children/parents";
export const holdsTickets = (s: FrameSection) => s.pages.some((p) => p.href === TICKETS);

export function TicketCount({ id, dot }: { id: string; dot?: boolean }) {
  return (
    <>
      <Suspense fallback={null}>
        <TicketBadge dot={dot} />
      </Suspense>
      <span id={id} className="sr-only">
        <Suspense fallback={null}>
          <TicketWords />
        </Suspense>
      </span>
    </>
  );
}

function TicketBadge({ dot }: { dot?: boolean }) {
  const w = use(useWalk().tickets);
  if (!w.n) return null;
  const look = w.late ? "bg-[var(--state-late)] text-[var(--ground)]" : "bg-[var(--action-soft)] text-[var(--action-soft-ink)]";
  return (
    <span
      data-testid="tickets-waiting"
      data-count="Tickets"
      data-late={w.late ? "" : undefined}
      data-n={w.n.toLocaleString("en-IN")}
      aria-hidden="true"
      className={`${DRAWN} ${dot ? "absolute -top-[var(--space-1)] left-[calc(100%-var(--space-1))]" : "rail-count ml-auto"} rounded-[var(--radius-pill)] px-[var(--space-1)] text-[length:var(--text-label)] font-semibold tabular-nums ${look}`}
    />
  );
}

function TicketWords() {
  const w = use(useWalk().tickets);
  return w.n ? <>{`${w.n.toLocaleString("en-IN")} parents waiting${w.late ? `, ${w.late} late` : ""}`}</> : null;
}

/** What waits on the person in Work (ADR 0262), on the Work line: unread chats, mentions, and tasks late or due today, as one number; its words in an element
 *  the link names as its description. Nothing while nothing waits. */
export const holdsWork = (s: FrameSection) => s.key === "work";

export function WorkCount({ id, dot }: { id: string; dot?: boolean }) {
  return (
    <>
      <Suspense fallback={null}>
        <WorkBadge dot={dot} />
      </Suspense>
      <span id={id} className="sr-only">
        <Suspense fallback={null}>
          <WorkWords />
        </Suspense>
      </span>
    </>
  );
}

function WorkBadge({ dot }: { dot?: boolean }) {
  const w = use(useWalk().work);
  if (!w.total) return null;
  return (
    <span
      data-testid="work-waiting"
      data-count="Work"
      data-n={w.total.toLocaleString("en-IN")}
      aria-hidden="true"
      className={`${DRAWN} ${dot ? "absolute -top-[var(--space-1)] left-[calc(100%-var(--space-1))]" : "rail-count ml-auto"} rounded-[var(--radius-pill)] bg-[var(--action-soft)] px-[var(--space-1)] text-[length:var(--text-label)] font-semibold text-[var(--action-soft-ink)] tabular-nums`}
    />
  );
}

function WorkWords() {
  const w = use(useWalk().work);
  return w.total ? <>{`${w.total.toLocaleString("en-IN")} waiting in Work: ${w.chats} unread chats, ${w.mentions} mentions, ${w.tasks} tasks late or due today`}</> : null;
}

export function Words() {
  const n = use(useWalk().waiting);
  return n ? <>{n.toLocaleString("en-IN")} waiting</> : null;
}
