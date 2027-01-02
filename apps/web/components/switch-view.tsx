"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/** A few choices that change what is shown in place, with no trip to the server (ADR 0334). One child an option: the chosen one is shown (this year's
 *  fees, next year's). `rows`: one table under it, and the choice cuts its rows: a row says what it is with `data-tags`, the page's css hides the
 *  rest. `param`: the choice is written to the address, so a form and a reload come back to it. */
export function SwitchView({ label, options, initial, param, rows, className, children }: { label: string; options: readonly { key: string; label: string; n?: number }[]; initial?: string; param?: string; rows?: boolean; className?: string; children: ReactNode }) {
  const id = useId();
  const [chosen, setOn] = useState(initial);
  const on = options.some((o) => o.key === chosen) ? (chosen as string) : options[0]?.key;
  const list = useRef<HTMLDivElement>(null);
  const choose = (key: string, focus = false) => {
    setOn(key);
    if (param) {
      const url = new URL(location.href);
      url.searchParams.set(param, key);
      history.replaceState(history.state, "", url);
    }
    if (focus) list.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
  };
  const keys = (e: KeyboardEvent) => {
    const to = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!to) return;
    e.preventDefault();
    const at = options.findIndex((o) => o.key === on);
    choose(options[(at + to + options.length) % options.length].key, true);
  };
  // as they were given, never through Children.toArray (components/detail-panel-client.tsx says why)
  const bodies = [children].flat();
  const panel = (key: string) => `${id}-${rows ? "rows" : key}`;
  return (
    <div className={className} data-rows={rows ? on : undefined}>
      {options.length > 1 ? (
        <div ref={list} role="tablist" aria-label={label} className="b-seg mb-[var(--space-2)]" onKeyDown={keys}>
          {options.map((o) => (
            <button key={o.key} type="button" role="tab" data-key={o.key} aria-selected={o.key === on} aria-controls={panel(o.key)} tabIndex={o.key === on ? 0 : -1} onClick={() => choose(o.key)}>
              {o.label}{o.n === undefined ? null : <span className="num">{o.n}</span>}
            </button>
          ))}
        </div>
      ) : null}
      {rows ? <div id={panel("")} role={options.length > 1 ? "tabpanel" : undefined} aria-label={label}>{children}</div> : options.map((o, i) => (
        <div key={o.key} id={panel(o.key)} role={options.length > 1 ? "tabpanel" : undefined} aria-label={options.length > 1 ? o.label : undefined} hidden={o.key !== on}>{bodies[i]}</div>
      ))}
    </div>
  );
}
