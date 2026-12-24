"use client";

import NextLink from "next/link";
import { Suspense, use, useEffect, useId, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Icon } from "@/lib/icons";
import { guideFor } from "@/lib/guide-path";
import { RAIL_COOKIE, RAIL_GROUPS, barOrder, locate } from "@/lib/menu";
import { BrandMark } from "../brand-mark";
import { useWalk, type FrameSection } from "./walk";

// The menu (ADR 0171, Nimish 8 Dec 2026; amended 10 Dec): a left rail grouped by the person's job. From 901 px it is a strip by default, each icon
// with its name small under it, so the page keeps its width; the toggle at its foot (or the "[" key) widens it to the labelled menu, moving
// the page over, never drawing over it, and the choice is kept in a cookie (globals.css `[data-rail-box]`, `data-expanded`); under 901 px it is a tab bar at the foot: four lines and More,
// whose sheet holds the rest, grouped. The logo is the rail's head; School setup (the coordinator's), Documents and Help are its foot. The page you are on is
// `aria-current="page"` on a soft accent wash. Only My day carries a count (docs/ux-rules.md rule 5), drawn quiet: small, after the word.

/** The page of the menu an address is: its path and, on the timetable, its view. */
function useHere(): string | undefined {
  const path = usePathname();
  const view = useSearchParams().get("view");
  return locate(view ? `${path}?view=${view}` : path)?.page.href;
}

function useLines(): { sections: readonly FrameSection[]; lit?: string; here?: string } {
  const { sections, lit } = useWalk();
  return { sections, lit, here: useHere() };
}

/** The count is the link's description, not its name: the badge is drawn in the link, its words sit beside it (aria-describedby, on a span
 *  that is always there, so the reference never dangles). It arrives after the page (`useWalk().waiting`). */
function Count({ id }: { id: string }) {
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
const holdsTickets = (s: FrameSection) => s.pages.some((p) => p.href === TICKETS);

function TicketCount({ id, dot }: { id: string; dot?: boolean }) {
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
      className={`${DRAWN} ${dot ? "absolute -top-[var(--space-1)] -right-[var(--space-2)]" : "rail-count ml-auto"} rounded-[var(--radius-pill)] px-[var(--space-1)] text-[length:var(--text-label)] font-semibold tabular-nums ${look}`}
    />
  );
}

function TicketWords() {
  const w = use(useWalk().tickets);
  return w.n ? <>{`${w.n.toLocaleString("en-IN")} parents waiting${w.late ? `, ${w.late} late` : ""}`}</> : null;
}

/** What waits on the person in Work (ADR 0262), on the Work line: unread chats, mentions, and tasks late or due today, as one number; its words in an element
 *  the link names as its description. Nothing while nothing waits. */
const holdsWork = (s: FrameSection) => s.key === "work";

function WorkCount({ id, dot }: { id: string; dot?: boolean }) {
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
      className={`${DRAWN} ${dot ? "absolute -top-[var(--space-1)] -right-[var(--space-2)]" : "rail-count ml-auto"} rounded-[var(--radius-pill)] bg-[var(--action-soft)] px-[var(--space-1)] text-[length:var(--text-label)] font-semibold text-[var(--action-soft-ink)] tabular-nums`}
    />
  );
}

function WorkWords() {
  const w = use(useWalk().work);
  return w.total ? <>{`${w.total.toLocaleString("en-IN")} waiting in Work: ${w.chats} unread chats, ${w.mentions} mentions, ${w.tasks} tasks late or due today`}</> : null;
}

function Words() {
  const n = use(useWalk().waiting);
  return n ? <>{n.toLocaleString("en-IN")} waiting</> : null;
}

const isOn = (s: FrameSection, lit?: string, here?: string) => s.key === lit || s.pages.some((p) => p.href === here);

/** The lines under each of the rail's headings (lib/menu.ts RAIL_GROUPS, ADR 0266: by place, Today to Office), the empty headings left out. */
function grouped(sections: readonly FrameSection[]): { key: string; label: string; lines: FrameSection[] }[] {
  return RAIL_GROUPS.map((g) => ({ key: g.key, label: g.label, lines: sections.filter((s) => s.place === g.key) })).filter((g) => g.lines.length);
}

const LINE = "flex min-h-[var(--tap)] items-center gap-[var(--space-2)] whitespace-nowrap rounded-[var(--radius-control)] px-[var(--space-2)] text-[length:var(--text-body)] no-underline focus-visible:outline-2";
const OFF = "text-[var(--menu-ink)] hover:bg-[var(--menu-hover)] hover:text-[var(--menu-ink)]";
const ON = "bg-[var(--action-soft)] font-semibold text-[var(--action-soft-ink)] hover:text-[var(--action-soft-ink)]";

/** Widen or fold the rail, keeping the choice for the next page and visit (read by components/app-frame.tsx, so the first paint is right). */
const flip = (was: boolean) => {
  document.cookie = `${RAIL_COOKIE}=${was ? "folded" : "open"}; path=/; max-age=31536000; samesite=lax`;
  return !was;
};

const DOCUMENTS = "/setup/documents";

/** The left rail, from 901 px wide. `setup`: the coordinator's School setup line in the foot. `expanded`: the person last left it widened. */
export function MenuRail({ setup, expanded: kept = false }: { setup: boolean; expanded?: boolean }) {
  const { sections, lit, here } = useLines();
  const path = usePathname();
  const uid = useId();
  // the school's documents, every member of staff's: a line of the foot of its own, so nobody looks for a policy inside School setup (ADR 0293)
  const inDocuments = path.startsWith(DOCUMENTS);
  const inSetup = !inDocuments && (lit === "setup" || here === "/setup");
  const [expanded, setExpanded] = useState(kept);
  const toggle = () => setExpanded(flip);
  // "[" folds and widens the menu, as in most tools with a side menu; never while typing
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']")) return;
      setExpanded(flip);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  return (
    <div data-rail-box data-expanded={expanded ? "" : undefined} className="print:hidden">
      <nav aria-label="Menu" data-menu data-rail>
        <div data-rail-head className="rail-head">
          <NextLink href="/my-day" prefetch={false} className="flex shrink-0 items-center rounded-[var(--radius-control)] no-underline focus-visible:outline-2">
            <BrandMark size="rail" />
          </NextLink>
        </div>
        {/* each group is a plain div, not a labelled region: its heading names it, and a page's own "Classes" region stays the only one */}
        <div className="rail-body">
          {grouped(sections).map((g, gi) => (
            <div key={g.key} data-rail-group={g.key} className="rail-group">
              <h2 id={`${uid}-${g.key}`} data-rail-heading className="rail-heading">
                {g.label}
              </h2>
              <ul className="grid gap-[var(--space-0)]">
                {g.lines.map((s, i) => {
                  const p = s.pages[0];
                  const on = isOn(s, lit, here);
                  const id = `${uid}-waiting`;
                  return (
                    <li key={s.key} data-section-group={s.key} data-lit={s.key === lit ? "" : undefined}>
                      <NextLink
                        href={p.href}
                        prefetch={gi === 0 && i === 0 ? undefined : false}
                        data-menu-section={s.key}
                        aria-label={s.label}
                        aria-current={on ? "page" : undefined}
                        aria-describedby={[p.counted ? id : "", holdsTickets(s) ? `${uid}-tickets` : "", holdsWork(s) ? `${uid}-work` : ""].filter(Boolean).join(" ") || undefined}
                        className={`${LINE} ${on ? ON : OFF}`}
                      >
                        {/* the tickets badge sits on the drawing, so the folded strip shows it too (ADR 0236) */}
                        <span className="relative flex">
                          <Icon name={s.icon} size={20} />
                          {holdsTickets(s) ? <TicketCount id={`${uid}-tickets`} dot /> : null}
                          {holdsWork(s) ? <WorkCount id={`${uid}-work`} dot /> : null}
                        </span>
                        {/* in the strip the name sits small under the drawing (ADR 0213 P7); on the full rail, the label beside it */}
                        <span className="rail-name" aria-hidden="true">
                          {s.label}
                        </span>
                        <span data-section-label className="rail-label">
                          {s.label}
                        </span>
                        {p.counted ? <Count id={id} /> : null}
                      </NextLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        <div data-rail-foot className="rail-foot">
          {setup ? (
            <NextLink href="/setup" prefetch={false} data-menu-section="setup" aria-label="School setup" aria-current={inSetup ? "page" : undefined} className={`${LINE} ${inSetup ? ON : OFF}`}>
              <Icon name="setup" size={20} />
              <span className="rail-name" aria-hidden="true">Setup</span>
              <span className="rail-label">School setup</span>
            </NextLink>
          ) : null}
          <NextLink href={DOCUMENTS} prefetch={false} data-menu-section="setup" aria-label="Documents" aria-current={inDocuments ? "page" : undefined} className={`${LINE} ${inDocuments ? ON : OFF}`}>
            <Icon name="form" size={20} />
            <span className="rail-name" aria-hidden="true">Documents</span>
            <span className="rail-label">Documents</span>
          </NextLink>
          <NextLink href={guideFor(path)} prefetch={false} aria-label="Help" data-ux="help" className={`${LINE} ${OFF}`}>
            <Icon name="help" size={20} />
            <span className="rail-name" aria-hidden="true">Help</span>
            <span className="rail-label">Help</span>
          </NextLink>
          <button
            type="button"
            data-rail-toggle
            aria-expanded={expanded}
            // the name starts with the words drawn on it (WCAG 2.5.3, axe label-content-name-mismatch): Expand folded, Fold menu open
            aria-label={expanded ? "Fold menu" : "Expand the menu's names"}
            aria-keyshortcuts="["
            title={expanded ? "Fold menu  [" : "Expand the menu's names  ["}
            onClick={toggle}
            className={`${LINE} ${OFF} cursor-pointer`}
          >
            <Icon name={expanded ? "collapse" : "expand"} size={20} />
            <span className="rail-name" aria-hidden="true">Expand</span>
            <span className="rail-label">Fold menu</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

/** The phone's menu: a tab bar fixed to the foot of the screen, five items at most, under 901 px. More than five lines: the first four and More,
 *  which opens a sheet with the rest, grouped. */
export function TabBar() {
  const { sections, lit, here } = useLines();
  const path = usePathname();
  const uid = useId();
  const box = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // a page change closes the sheet (a line in it was followed): kept as the path it was opened on
  const [at, setAt] = useState(path);
  if (at !== path) {
    setAt(path);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent | TouchEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("touchstart", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("touchstart", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const more = sections.length > 5;
  const bar = barOrder(sections);
  const tabs = more ? bar.slice(0, 4) : sections;
  const rest = more ? bar.slice(4) : [];
  const tab = "flex min-h-14 w-full flex-col items-center justify-center gap-[var(--space-0)] px-[var(--space-0)] text-[length:var(--text-label)] no-underline [-webkit-tap-highlight-color:transparent]";
  return (
    <nav
      ref={box}
      aria-label="Menu"
      data-menu
      data-tabbar
      className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--line)] bg-[var(--panel)] pb-[env(safe-area-inset-bottom)] print:hidden"
    >
      {open ? (
        <div id={`${uid}-sheet`} data-tabbar-sheet className="tabbar-sheet absolute inset-x-0 bottom-full overflow-y-auto border-t border-[var(--line)] bg-[var(--panel)] p-[var(--space-2)] shadow-[var(--shadow-pop)]">
          {grouped(rest).map((g) => (
            <div key={g.key} data-rail-group={g.key} className="pb-[var(--space-1)]">
              <h2 id={`${uid}-${g.key}`} data-rail-heading className="px-[var(--space-2)] py-[var(--space-1)] text-[length:var(--text-eyebrow)] font-semibold tracking-wide text-[var(--ink-muted)] uppercase">
                {g.label}
              </h2>
              <ul className="grid">
                {g.lines.map((s) => {
                  const on = isOn(s, lit, here);
                  return (
                    <li key={s.key} data-section-group={s.key} data-lit={s.key === lit ? "" : undefined}>
                      <NextLink href={s.pages[0].href} prefetch={false} data-menu-section={s.key} aria-current={on ? "page" : undefined} className={`${LINE} ${on ? ON : "text-[var(--ink)] hover:bg-[var(--surface)]"}`}>
                        <Icon name={s.icon} size={20} />
                        <span data-section-label>{s.label}</span>
                      </NextLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
      {/* each tab as wide as its label plus an equal share of what is left: five equal columns clipped "Assessments" at 400 px */}
      <ul className="flex">
        {tabs.map((s) => {
          const p = s.pages[0];
          const on = isOn(s, lit, here);
          const id = `${uid}-waiting`;
          return (
            <li key={s.key} data-section-group={s.key} data-lit={s.key === lit ? "" : undefined} className="min-w-0 flex-auto">
              <NextLink
                href={p.href}
                prefetch={false}
                data-menu-section={s.key}
                aria-label={s.label}
                aria-current={on ? "page" : undefined}
                aria-describedby={[p.counted ? id : "", holdsTickets(s) ? `${uid}-tab-tickets` : "", holdsWork(s) ? `${uid}-tab-work` : ""].filter(Boolean).join(" ") || undefined}
                className={`${tab} ${on ? "font-semibold text-[var(--action)]" : "text-[var(--ink-muted)]"}`}
              >
                <span className="relative">
                  <Icon name={s.icon} size={22} />
                  {holdsTickets(s) ? <TicketCount id={`${uid}-tab-tickets`} dot /> : null}
                  {holdsWork(s) ? <WorkCount id={`${uid}-tab-work`} dot /> : null}
                </span>
                <span data-section-label className="max-w-full truncate">
                  {s.label}
                </span>
                {p.counted ? (
                  <span className="sr-only" id={id}>
                    <Suspense fallback={null}>
                      <Words />
                    </Suspense>
                  </span>
                ) : null}
              </NextLink>
            </li>
          );
        })}
        {more ? (
          <li className="min-w-0 flex-auto">
            <button
              ref={button}
              type="button"
              aria-expanded={open}
              aria-controls={open ? `${uid}-sheet` : undefined}
              onClick={() => setOpen(!open)}
              className={`${tab} cursor-pointer ${open || rest.some((s) => isOn(s, lit, here)) ? "font-semibold text-[var(--action)]" : "text-[var(--ink-muted)]"}`}
            >
              <span aria-hidden="true">
                <Icon name="more" size={22} />
              </span>
              <span>More</span>
            </button>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}
