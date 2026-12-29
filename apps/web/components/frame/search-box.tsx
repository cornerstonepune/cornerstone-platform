"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/lib/icons";
import { placesFor, startersFor } from "@/lib/places";
import { useWalk } from "./walk";

// The search in the bar: a typeahead with no results page (docs/frontend/screens.json `bar`). What is typed goes in the body of a
// POST to /api/search and nowhere else: not in an address, not in a log line, not in any analytics call (there is none). At most
// five suggestions come back; choosing one opens its screen. A field, not a form: nothing here can put the term in an address.
// A page of the person's own menu is offered first when a word names it ("fees", "absent", "notice": lib/places.ts, matched here and
// sent nowhere), and before anything is typed the box offers three jobs the person's menu holds.
type Hit = { label: string; href: string };

// `ask`: the assistant is open to this person (ADR 0264 pilot); then, once something is typed, the panel ends with "Ask the assistant".
// The question is not handed over: /work/ask opens empty, so nothing typed reaches an address.
export function SearchBox({ ask = false }: { ask?: boolean }) {
  const [typed, setTyped] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [at, setAt] = useState(-1);
  // on a phone the box is about 100px wide: "Find a child or paper" showed as "Find a" (live review 18 Dec), so it says "Search" there
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(max-width: 700px)");
    const set = () => setNarrow(q.matches);
    set();
    q.addEventListener("change", set);
    return () => q.removeEventListener("change", set);
  }, []);
  const { sections, places } = useWalk();
  const pages = [...sections.flatMap((d) => d.pages), ...places];
  const [starting, setStarting] = useState(false);
  const list = useId();
  const router = useRouter();
  const asked = useRef(0);

  useEffect(() => {
    const q = typed.trim();
    const mine = ++asked.current;
    if (!q) {
      // an empty field offers nothing: the suggestions are put away when the typing is
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHits(null);
      return;
    }
    const wait = setTimeout(async () => {
      try {
        const res = await fetch("/api/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q }), cache: "no-store" });
        const got = res.ok ? ((await res.json()) as { hits: Hit[] }).hits : [];
        if (mine === asked.current) {
          setHits([...placesFor(pages, q).map((p) => ({ label: `Go to ${p.label}`, href: p.href })), ...got].slice(0, 5));
          setAt(-1);
        }
      } catch {
        if (mine === asked.current) setHits([]);
      }
    }, 150);
    return () => clearTimeout(wait);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the menu's pages do not change while the page is open
  }, [typed]);
  const starters = starting && !typed.trim() ? startersFor(pages).map((p) => ({ label: p.label, href: p.href })) : null;
  const shown = hits ?? starters;

  const open = (h: Hit) => {
    setTyped("");
    setHits(null);
    setStarting(false);
    router.push(h.href);
  };

  return (
    <div role="search" aria-label="Find a child or paper" className="relative min-w-0 max-[700px]:flex-1 max-[700px]:basis-0 min-[701px]:shrink-0">
      <label className="sr-only" htmlFor="bar-search">
        Search
      </label>
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--ink-muted)]">
        <Icon name="search" size={16} />
      </span>
      <input
        id="bar-search"
        name="q"
        type="search"
        role="combobox"
        aria-expanded={shown !== null}
        aria-controls={list}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={narrow ? "Search" : "Find a child, paper or page"}
        value={typed}
        onChange={(e) => setTyped(e.target.value.slice(0, 80))}
        onFocus={() => setStarting(true)}
        onBlur={() => setTimeout(() => setStarting(false), 150)}
        onKeyDown={(e) => {
          const n = shown?.length ?? 0;
          if (e.key === "ArrowDown" && n) {
            e.preventDefault();
            setAt((at + 1) % n);
          } else if (e.key === "ArrowUp" && n) {
            e.preventDefault();
            setAt((at - 1 + n) % n);
          } else if (e.key === "Enter" && shown?.length) {
            e.preventDefault();
            open(shown[Math.max(at, 0)]);
          } else if (e.key === "Escape") {
            setHits(null);
            setStarting(false);
          }
        }}
        className="min-h-[var(--tap)] w-full rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--panel)] shadow-[var(--shadow-tile)] pr-[var(--space-2)] pl-9 text-[length:var(--text-secondary)] text-[var(--ink)] md:w-[var(--search-w)] md:focus:w-85"
      />
      {shown !== null ? (
        <div id={list} className="b-float absolute top-full right-0 left-0 z-40 mt-1 rounded-[var(--radius-card)] p-[var(--space-1)] text-[var(--ink)] md:w-105 md:left-auto">
          {shown.length ? (
            <ul aria-label={hits ? "Found" : "Start here"} role="listbox">
              {shown.map((h, i) => (
                <li key={h.href} role="option" aria-selected={i === at}>
                  <a
                    href={h.href}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.preventDefault();
                      open(h);
                    }}
                    className={`block min-h-[var(--tap)] rounded-[var(--radius-control)] px-[var(--space-2)] py-[var(--space-2)] text-[length:var(--text-label)] no-underline ${i === at ? "bg-[var(--highlight)]" : "hover:bg-[var(--surface)]"}`}
                  >
                    {h.label}
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="px-[var(--space-2)] py-[var(--space-2)] text-[length:var(--text-label)]">
              Nothing found: try part of a name, a Sr. No., a skill or a paper code.
            </p>
          )}
          {hits && ask ? (
            <a
              href="/work/ask"
              data-ask-link
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.preventDefault();
                open({ label: "Ask the assistant", href: "/work/ask" });
              }}
              className="mt-1 flex min-h-[var(--tap)] items-center gap-[var(--space-1)] rounded-[var(--radius-control)] border-t border-[var(--line)] px-[var(--space-2)] py-[var(--space-2)] text-[length:var(--text-label)] no-underline hover:bg-[var(--surface)]"
            >
              Ask the assistant
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
