"use client";

import NextLink from "next/link";
import { Suspense, use, useEffect, useId, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Icon } from "@/lib/icons";
import { guideFor } from "@/lib/guide-path";
import { GROUPS, groupLabel, locate, type GroupKey } from "@/lib/menu";
import { BrandMark } from "../brand-mark";
import { useWalk, type FrameSection } from "./walk";

// The menu (ADR 0171, Nimish 8 Dec 2026): a left rail grouped by the person's job. From 901 px it is a thin strip of icons that
// opens over the page when the pointer rests on it (a short wait, so passing over it does nothing) and on keyboard focus (globals.css
// `[data-rail-box]`, `data-open`); under 901 px it is a tab bar at the foot: four lines and More,
// whose sheet holds the rest, grouped. The logo is the rail's head; School setup (the coordinator's) and Help are its foot. The page you are on is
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

function Words() {
  const n = use(useWalk().waiting);
  return n ? <>{n.toLocaleString("en-IN")} waiting</> : null;
}

const isOn = (s: FrameSection, lit?: string, here?: string) => s.key === lit || s.pages[0].href === here;

/** The lines of each group, in the order of GROUPS, the empty groups left out. */
function grouped(sections: readonly FrameSection[]): { key: GroupKey; lines: FrameSection[] }[] {
  return GROUPS.map((g) => ({ key: g.key, lines: sections.filter((s) => s.group === g.key) })).filter((g) => g.lines.length);
}

/** How long the pointer rests on the strip before it opens: passing over it on the way to the page opens nothing. */
const OPEN_AFTER_MS = 120;

const LINE = "flex min-h-[var(--tap)] items-center gap-[var(--space-2)] whitespace-nowrap rounded-[var(--radius-control)] px-[var(--space-2)] text-[length:var(--text-body)] no-underline focus-visible:outline-2";
const OFF = "text-[var(--menu-ink)] hover:bg-[var(--menu-hover)] hover:text-[var(--menu-ink)]";
const ON = "bg-[var(--action-soft)] font-semibold text-[var(--action-soft-ink)] hover:text-[var(--action-soft-ink)]";

/** The left rail, from 901 px wide. `setup`: the coordinator's School setup line in the foot. */
export function MenuRail({ coordinator, setup }: { coordinator: boolean; setup: boolean }) {
  const { sections, lit, here } = useLines();
  const path = usePathname();
  const uid = useId();
  const inSetup = lit === "setup" || here === "/setup";
  // Opened by a pointer that moves over the lines and rests there (OPEN_AFTER_MS); the logo's head never opens it, so a pointer left in
  // the corner as the page loads does not cover the page. Move, not enter: a pointer that was inside before the page could listen still
  // opens it once it moves.
  const [open, setOpen] = useState(false);
  const wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(wait.current), []);
  const move = (e: React.PointerEvent) => {
    if (open || wait.current !== undefined || (e.target as Element).closest("[data-rail-head]")) return;
    wait.current = setTimeout(() => {
      wait.current = undefined;
      setOpen(true);
    }, OPEN_AFTER_MS);
  };
  const leave = () => {
    clearTimeout(wait.current);
    wait.current = undefined;
    setOpen(false);
  };
  return (
    <div data-rail-box className="print:hidden">
      <nav aria-label="Menu" data-menu data-rail data-open={open ? "" : undefined} onPointerMove={move} onPointerLeave={leave}>
        <div data-rail-head className="rail-head">
          <NextLink href="/my-day" prefetch className="flex shrink-0 items-center rounded-[var(--radius-control)] no-underline focus-visible:outline-2">
            <BrandMark size="rail" />
          </NextLink>
        </div>
        <div className="rail-body">
          {grouped(sections).map((g, gi) => (
            <section key={g.key} data-rail-group={g.key} aria-labelledby={`${uid}-${g.key}`} className="rail-group">
              <h2 id={`${uid}-${g.key}`} data-rail-heading className="rail-heading">
                {groupLabel(g.key, coordinator)}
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
                        aria-describedby={p.counted ? id : undefined}
                        className={`${LINE} ${on ? ON : OFF}`}
                      >
                        <Icon name={s.icon} size={20} />
                        {/* folded, the name sits small under the drawing (ADR 0213 P7: the lit line names the page); open, the full label */}
                        {/* drawn from data-name, so the line's text (and a probe reading it) is the label once */}
                        <span className="rail-name" aria-hidden="true" data-name={s.label} />
                        <span data-section-label className="rail-label">
                          {s.label}
                        </span>
                        {p.counted ? <Count id={id} /> : null}
                      </NextLink>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
        <div data-rail-foot className="rail-foot">
          {setup ? (
            <NextLink href="/setup" prefetch={false} data-menu-section="setup" aria-label="School setup" aria-current={inSetup ? "page" : undefined} className={`${LINE} ${inSetup ? ON : OFF}`}>
              <Icon name="setup" size={20} />
              <span className="rail-label">School setup</span>
            </NextLink>
          ) : null}
          <NextLink href={guideFor(path)} prefetch={false} aria-label="Help" data-ux="help" className={`${LINE} ${OFF}`}>
            <Icon name="help" size={20} />
            <span className="rail-label">Help</span>
          </NextLink>
        </div>
      </nav>
    </div>
  );
}

/** The phone's menu: a tab bar fixed to the foot of the screen, five items at most, under 901 px. More than five lines: the first four and More,
 *  which opens a sheet with the rest, grouped. */
export function TabBar({ coordinator }: { coordinator: boolean }) {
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
  const tabs = more ? sections.slice(0, 4) : sections;
  const rest = more ? sections.slice(4) : [];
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
            <section key={g.key} data-rail-group={g.key} aria-labelledby={`${uid}-${g.key}`} className="pb-[var(--space-1)]">
              <h2 id={`${uid}-${g.key}`} data-rail-heading className="px-[var(--space-2)] py-[var(--space-1)] text-[length:var(--text-eyebrow)] font-semibold tracking-wide text-[var(--ink-muted)] uppercase">
                {groupLabel(g.key, coordinator)}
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
            </section>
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
                aria-current={on ? "page" : undefined}
                aria-describedby={p.counted ? id : undefined}
                className={`${tab} ${on ? "font-semibold text-[var(--action)]" : "text-[var(--ink-muted)]"}`}
              >
                <span className="relative" aria-hidden="true">
                  <Icon name={s.icon} size={22} />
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
