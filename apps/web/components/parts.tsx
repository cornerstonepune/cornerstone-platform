import { classSaid } from "@/lib/grade-said";
import type { ReactNode } from "react";
import type { Session } from "@/lib/auth";
import { Card } from "./cards";
import { Tip } from "./tip";
import { Trail } from "./trail";

// The small parts a page is made of: the page's head and body, a panel, a pill, a tile, a notice. (They lived in the old shell's file.)

/** The eyebrow says something the title does not (a day and a class, a count waiting, a stage): one that only repeats the title is
 *  not drawn (Nimish, 11 Nov 2026: "these kinds of empty spaces should not be there"). */
export const eyebrowSays = (stage: string, title: string) => {
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return norm(stage) !== "" && norm(stage) !== norm(title);
};

/** The head of a page: the trail (the door, then the thing), the tile of its part of school life, the one h1 with what the page is for
 *  behind its ⓘ (ADR 0279: no explaining line under a title), and the facts line when it says more than the title. `inColumn`: drawn inside a Screen's main column (beside the rail, as the wireframes' `.page` grid), so the
 *  column's own padding holds it and no rule or divider follows it. */
/** The longest title that sits in the top bar beside the search (ADR 0321): 40 letters fit a 1200 px window; a longer one stays at the head of the page. */
const TITLE_IN_BAR = 40;

export function PageHeader({ stage, stageName, title, heading, sub, lead, inColumn, chip, trail }: { stage: string; title: string; /** a name after the eyebrow, drawn as EntityLink */ stageName?: ReactNode; /** the title as drawn, when it is a name that links (EntityLink) */ heading?: ReactNode; sub: string; /** what this one thing is, in its own words (a lesson's objective, a paper's code): the school's fact, always seen */ lead?: ReactNode; inColumn?: boolean; /** a state chip beside the eyebrow (the Timetable: Live or Planning) */ chip?: ReactNode; /** the page's own path, in place of the door and the thing */ trail?: ReactNode }) {
  return (
    <header className={inColumn ? undefined : "border-b border-[var(--line)] px-[var(--space-3)] pt-3 pb-3 md:px-[var(--space-4)]"}>
      {/* where you are and the title: in the top bar where the window has room for them (blocks.css `.b-titlebar`), else at the head of the page */}
      <div className="b-titlebar" data-in-bar={inColumn && title.length <= TITLE_IN_BAR ? "" : undefined}>
        {trail ?? <Trail thing={heading ?? title} title={title} />}
        <div data-pagehead="">
          <h1 className="text-title-page leading-tight md:text-title-page">{heading ?? classSaid(title)}</h1>
          {sub ? (
            <span data-purpose="">
              <Tip term={title}>{sub}</Tip>
            </span>
          ) : null}
        </div>
      </div>
      {eyebrowSays(stage, title) || chip || lead ? (
        <div className="min-w-0">
          {eyebrowSays(stage, title) || chip ? (
            <div className="flex flex-wrap items-center gap-[var(--space-1)] text-[length:var(--text-eyebrow)] text-[var(--ink-muted)]" data-testid="stage">
              {eyebrowSays(stage, title) ? (
                <span>
                  {classSaid(stage)}
                  {stageName ? <> · {stageName}</> : null}
                </span>
              ) : null}
              {chip}
            </div>
          ) : null}
          {lead ? <p className="m-0 max-w-prose text-[var(--ink)]" data-lead="">{lead}</p> : null}
        </div>
      ) : null}
    </header>
  );
}

export function Body({ children }: { children: ReactNode }) {
  return <div className="min-w-0 flex-1 px-[var(--space-3)] pt-[var(--space-3)] pb-[var(--space-5)] md:px-[var(--space-4)]">{children}</div>;
}

// `label` names the panel as a region for a screen reader (and a test); `id` makes it a link target. The panel is
// the grid item itself — never wrap it to name it: a wrapper loses the card's min-width and a wide table then
// pushes a phone's page sideways.
export function Panel({ title, aside, label, id, children }: { title: string; aside?: ReactNode; label?: string; id?: string; children: ReactNode }) {
  return (
    <Card as="section" className={id ? "scroll-mt-6" : undefined} aria-label={label} id={id}>
      <div className="flex flex-wrap items-baseline justify-between gap-[var(--space-2)]">
        <h2 className="font-heading text-body">{title}</h2>
        {aside ? <div className="fact text-[length:var(--text-caption)] text-basalt/55">{aside}</div> : null}
      </div>
      <div className="min-w-0 overflow-x-auto">{children}</div>
    </Card>
  );
}

export function Pill({ tone, children }: { tone: "neem" | "bamboo" | "terracotta" | "monsoon"; children: ReactNode }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

// The material a state is drawn in. One place, because two screens now show the same states and a
// second copy is a second vocabulary.
export const TONE_BG = { neem: "bg-neem", bamboo: "bg-bamboo", terracotta: "bg-terracotta", monsoon: "bg-monsoon" } as const;
export const TONE_EDGE = { neem: "border-l-neem", bamboo: "border-l-bamboo", terracotta: "border-l-terracotta", monsoon: "border-l-monsoon" } as const;
export type Tone = keyof typeof TONE_BG;

export function Tile({ tone, n, words }: { tone: Tone; n: number; words: string }) {
  return (
    <Card compact className={`border-l-4 ${TONE_EDGE[tone]}`}>
      <div className="font-heading text-title-page leading-none">{n}</div>
      <div className="text-label text-basalt/62">{words}</div>
    </Card>
  );
}

export function Bar({ tone, share, width }: { tone: Tone; share: number; width: number }) {
  return (
    <span className="inline-block h-1.5 bg-basalt/10" style={{ width }} aria-hidden="true">
      <span className={`block h-full ${TONE_BG[tone]}`} style={{ width: `${Math.round(share * 100)}%` }} />
    </span>
  );
}

const NOTICE = { neem: "bg-neem/10", bamboo: "bg-[var(--state-wait-bg)]", terracotta: "bg-terracotta/10" };
/** Said back after a click: done (green), to confirm or waiting (amber), refused (red). */
export function Notice({ tone, children, alert }: { tone: keyof typeof NOTICE; children: ReactNode; alert?: boolean }) {
  return (
    <Card as="p" tone="quiet" compact className={`mb-4 block text-label ${NOTICE[tone]}`} role={alert ? "alert" : "status"}>
      {children}
    </Card>
  );
}

// Three signals, never two: blank, wrong, and wrong-with-working stay distinct (rule 5).
export function MarkPill({ status, working }: { status: string; working?: string }) {
  if (status === "correct") return <Pill tone="neem">right</Pill>;
  if (status === "blank") return <Pill tone="monsoon">blank</Pill>;
  if (status === "wrong") return <Pill tone="terracotta">{working ? "wrong · with working" : "wrong"}</Pill>;
  if (status === "unreadable") return <Pill tone="bamboo">could not read</Pill>;
  if (status === "needs_teacher") return <Pill tone="bamboo">for you to judge</Pill>;
  return <Pill tone="monsoon">{status}</Pill>;
}

/** The classes a person teaches, as the menu says them: the coordinator's are every class. */
export function classesSaid(me: Pick<Session, "role" | "classes">): string {
  if (me.role === "coordinator") return "Every class";
  return me.classes?.length ? `Teaches ${me.classes.join(", ")}` : "No class yet";
}
