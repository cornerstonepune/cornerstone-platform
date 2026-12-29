"use client";

import NextLink from "next/link";
import { Suspense, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Icon } from "@/lib/icons";
import { guideFor } from "@/lib/guide-path";
import { RAIL_COOKIE, RAIL_GROUPS, barOrder, inSetup, locate } from "@/lib/menu";
import { BrandMark } from "../brand-mark";
import { Count, TicketCount, Words, WorkCount, holdsTickets, holdsWork } from "./rail-counts";
import { useWalk, type FrameSection } from "./walk";

// The menu (ADR 0171; ADR 0321, Nimish 29 Dec 2026): a left rail, each line a drawing and its name under the heading a person looks for it by. Where the
// window has room it is open; a narrow one (a tablet, half a screen) starts as a strip, each drawing with its name small under it. The toggle at its foot (or
// the "[" key) folds or opens it, moving the page over, never drawing over it, and the choice is kept in a cookie (globals.css `[data-rail-box]`,
// `data-expanded`). Under 901 px it is a tab bar at the foot: four lines and More, whose sheet holds the rest, grouped. The logo is the rail's head; School
// setup, Documents and Help are its foot. The page you are on is `aria-current="page"`, raised in white off the grey rail.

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

const isOn = (s: FrameSection, lit?: string, here?: string) => s.key === lit || s.pages.some((p) => p.href === here);

/** The lines under each of the rail's headings (lib/menu.ts RAIL_GROUPS), the empty headings left out. A heading its one line would only repeat (Money) is
 *  not written: `said`. A hairline above it says that the heading before it has ended (globals.css `[data-unsaid]`). */
function grouped(sections: readonly FrameSection[]): { key: string; label: string; said: boolean; lines: FrameSection[] }[] {
  return RAIL_GROUPS.map((g) => ({ key: g.key, label: g.label, lines: sections.filter((s) => s.place === g.key) }))
    .filter((g) => g.lines.length)
    .map((g) => ({ ...g, said: g.lines.length > 1 || g.lines[0].label !== g.label }));
}

const LINE = "flex min-h-[var(--tap)] items-center gap-[var(--space-2)] whitespace-nowrap rounded-[var(--radius-control)] px-[var(--space-2)] text-[length:var(--text-body)] no-underline focus-visible:outline-2";
const OFF = "text-[var(--menu-ink-muted)] hover:bg-[var(--menu-hover)] hover:text-[var(--menu-ink)]";
const ON = "bg-[var(--panel)] font-semibold text-[var(--menu-ink)] shadow-[var(--shadow-tile)] hover:text-[var(--menu-ink)]";

/** Keep the choice for the next page and visit (read by components/app-frame.tsx, so the first paint is right). */
const keep = (open: boolean) => {
  document.cookie = `${RAIL_COOKIE}=${open ? "open" : "folded"}; path=/; max-age=31536000; samesite=lax`;
};
/** Whether the window has room for the open rail beside a page: what a person who has never chosen gets (globals.css says the same width). */
const ROOM = "(min-width: 1400px)";
const onRoom = (said: () => void) => {
  const q = window.matchMedia(ROOM);
  q.addEventListener("change", said);
  return () => q.removeEventListener("change", said);
};
const hasRoom = () => window.matchMedia(ROOM).matches;

const DOCUMENTS = "/setup/documents";

/** The left rail, from 901 px wide. `setup`: the School setup line in the foot. `chosen`: whether the person last left it open or folded, if they ever chose. */
export function MenuRail({ setup, chosen }: { setup: boolean; chosen?: "open" | "folded" }) {
  const { sections, lit, here } = useLines();
  const path = usePathname();
  const uid = useId();
  // the school's documents, every member of staff's: a line of the foot of its own, so nobody looks for a policy inside School setup (ADR 0293)
  const inDocuments = path.startsWith(DOCUMENTS);
  // School setup lights for its own pages, Staff's among them, when the walk did not begin on a line of the rail
  const onSetup = !lit && inSetup(path);
  const [kept, setKept] = useState(chosen);
  const room = useSyncExternalStore(onRoom, hasRoom, () => true);
  const expanded = kept ? kept === "open" : room;
  const toggle = () => {
    keep(!expanded);
    setKept(expanded ? "folded" : "open");
  };
  // "[" folds and widens the menu, as in most tools with a side menu; never while typing
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']")) return;
      keep(!expanded);
      setKept(expanded ? "folded" : "open");
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [expanded]);
  return (
    <div data-rail-box data-expanded={kept === "folded" ? undefined : (kept ?? "auto")} className="print:hidden">
      <nav aria-label="Menu" data-menu data-rail>
        <div data-rail-head className="rail-head">
          <NextLink href="/my-day" prefetch={false} className="flex shrink-0 items-center rounded-[var(--radius-control)] no-underline focus-visible:outline-2">
            <BrandMark size="rail" />
            <span aria-hidden="true" className="rail-word">
              Cornerstone
            </span>
          </NextLink>
        </div>
        {/* each group is a plain div, not a labelled region: its heading names it, and a page's own "Classes" region stays the only one */}
        <div className="rail-body">
          {grouped(sections).map((g, gi) => (
            <div key={g.key} data-rail-group={g.key} data-unsaid={g.said ? undefined : ""} className="rail-group">
              {g.said ? (
                <h2 id={`${uid}-${g.key}`} data-rail-heading className="rail-heading">
                  {g.label}
                </h2>
              ) : null}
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
                        {/* the count sits on the drawing in the strip (ADR 0236) and at the line's end when the rail is open (globals.css `.rail-mark`) */}
                        <span className="rail-mark">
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
            <NextLink href="/setup" prefetch={false} data-menu-section="setup" aria-label="School setup" aria-current={onSetup ? "page" : undefined} className={`${LINE} ${onSetup ? ON : OFF}`}>
              <Icon name="setup" size={20} />
              <span className="rail-name" aria-hidden="true">School setup</span>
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
 *  which opens a sheet with the rest, grouped, and under them what the rail's foot holds: School setup (`setup`: for a person who has it), Documents and Help. */
export function TabBar({ setup }: { setup: boolean }) {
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
  const inDocuments = path.startsWith(DOCUMENTS);
  const foot: { href: string; label: string; icon: "setup" | "form" | "help"; on: boolean }[] = [
    ...(setup ? [{ href: "/setup", label: "School setup", icon: "setup" as const, on: !lit && inSetup(path) }] : []),
    { href: DOCUMENTS, label: "Documents", icon: "form", on: inDocuments },
    { href: guideFor(path), label: "Help", icon: "help", on: false },
  ];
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
            <div key={g.key} data-rail-group={g.key} data-unsaid={g.said ? undefined : ""} className="pb-[var(--space-1)]">
              {g.said ? (
                <h2 id={`${uid}-${g.key}`} data-rail-heading className="px-[var(--space-2)] py-[var(--space-1)] text-[length:var(--text-eyebrow)] text-[var(--ink-faint)]">
                  {g.label}
                </h2>
              ) : null}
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
          <ul data-tabbar-foot className="grid">
            {foot.map((f) => (
              <li key={f.label}>
                <NextLink href={f.href} prefetch={false} data-menu-section={f.icon === "help" ? undefined : "setup"} aria-current={f.on ? "page" : undefined} className={`${LINE} ${f.on ? ON : "text-[var(--ink)] hover:bg-[var(--surface)]"}`}>
                  <Icon name={f.icon} size={20} />
                  {f.label}
                </NextLink>
              </li>
            ))}
          </ul>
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
              className={`${tab} cursor-pointer ${open || rest.some((s) => isOn(s, lit, here)) || foot.some((f) => f.on) ? "font-semibold text-[var(--action)]" : "text-[var(--ink-muted)]"}`}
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
