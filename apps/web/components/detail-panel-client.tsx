"use client";

import { useEffect, useLayoutEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/cards";
import { Icon } from "@/lib/icons";
import { restorePlace, savePlace } from "@/components/place-link";
import { StatusChip, type State } from "@/components/status-chip";

// The DetailPanel's behaviour (components/detail-panel.tsx): it takes focus when it opens (its title), Escape or the × closes it and focus
// goes back to the thing that opened it, and its tabs are a WAI-ARIA tab list (arrow keys, Home, End; one tab stop). The tab chosen is kept
// in the address (`tab=`) without a reload, so a link or a reload opens the same tab.
const RETURN = "cs.panel-return";

const remember = (key: string) => {
  try {
    sessionStorage.setItem(RETURN, key);
  } catch {
    // storage refused (a private window): focus then starts at the top of the page, as after any page change
  }
};

/** A key the person is typing into (a field, a list, the lesson form's picker) is theirs, not the panel's. */
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (!!t.closest("input, select, textarea, [data-picker]") || t.isContentEditable);

export function PanelShell({ openKey, closeHref, inline, children }: { openKey: string; closeHref?: string; inline?: boolean; children: ReactNode }) {
  const router = useRouter();
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!inline) box.current?.querySelector<HTMLElement>("[data-panel-title]")?.focus({ preventScroll: window.matchMedia("(min-width: 1000px)").matches });
  }, [openKey, inline]);
  useEffect(() => {
    if (inline || !closeHref) return;
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || typing(e.target) || document.querySelector("dialog[open]")) return;
      remember(openKey);
      router.replace(closeHref, { scroll: false });
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [openKey, closeHref, router, inline]);
  return (
    <Card
      as="aside"
      ref={box}
      id={inline ? undefined : "detail-panel"}
      data-inline={inline ? "" : undefined}
      data-block="DetailPanel"
      data-panel="open"
      data-open={openKey}
      aria-labelledby="panel-h"
      className="b-dpanel"
      onClickCapture={(e) => {
        if ((e.target as Element).closest("[data-panel-close]")) remember(openKey);
      }}
    >
      {children}
    </Card>
  );
}

/** The modal window of a DetailPanel (ADR 0185): a native dialog opened over the page. Close, Escape (the dialog's cancel) and a click on the backdrop shut it:
 *  the dialog closes first, so it is gone at once, then the address follows. */
export function PanelDialog({ openKey, closeHref, head, actions, children }: { openKey: string; closeHref: string; head: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null);
  const down = useRef(false);
  useLayoutEffect(restorePlace, []);
  useEffect(() => {
    const d = box.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, [openKey]);
  const close = () => {
    box.current?.close();
    remember(openKey);
    savePlace();
    router.replace(closeHref, { scroll: false });
  };
  return (
    <dialog
      ref={box}
      aria-labelledby="panel-h"
      data-block="DetailPanel"
      data-panel="open"
      data-open={openKey}
      className="b-modal"
      onCancel={(e) => {
        e.preventDefault();
        if (typing(document.activeElement)) return;
        close();
      }}
      onPointerDown={(e) => {
        down.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && down.current) close();
        down.current = false;
      }}
    >
      <header className="b-modal-head">
        <div className="b-dpanel-head">{head}</div>
        {actions}
        <button type="button" onClick={close} className="b-modal-x">
          <Icon name="close" size={20} />
          Close
        </button>
      </header>
      <div className="b-modal-body">{children}</div>
    </dialog>
  );
}

/** Drawn with the summary (nothing open): the thing a closed panel had open takes the focus back. */
export function PanelReturn() {
  useEffect(() => {
    let key: string | null = null;
    try {
      key = sessionStorage.getItem(RETURN);
      sessionStorage.removeItem(RETURN);
    } catch {
      return;
    }
    if (key) document.querySelector<HTMLElement>(`[data-open-key="${CSS.escape(key)}"]`)?.focus();
  }, []);
  return null;
}

export function PanelTabs({ tabs, initial, children }: { tabs: readonly { key: string; label: string; /** what waits behind the tab, in a chip beside its name */ chip?: { state: State; words: string } }[]; initial?: string; children: ReactNode }) {
  const id = useId();
  const [chosen, setOn] = useState(initial ?? tabs[0]?.key);
  // the tab the address names changed from outside (a form comes back to its own tab): follow it. A tab chosen here is written to the address
  // by `choose`, so the address then names what is already shown and nothing remounts: the focus stays where the arrow keys put it
  const [named, setNamed] = useState(initial);
  if (initial !== named) {
    setNamed(initial);
    if (initial) setOn(initial);
  }
  // a tab chosen by hand can be gone when the same thing is drawn again (a removed question has no Change tab): the first is shown then,
  // never a panel with every tab hidden
  const on = tabs.some((t) => t.key === chosen) ? chosen : tabs[0]?.key;
  const list = useRef<HTMLDivElement>(null);
  const choose = (key: string, focus = false) => {
    setOn(key);
    const url = new URL(location.href);
    url.searchParams.set("tab", key);
    history.replaceState(history.state, "", url);
    if (focus) list.current?.querySelector<HTMLElement>(`[data-tab="${key}"]`)?.focus();
  };
  const keys = (e: KeyboardEvent) => {
    const at = tabs.findIndex((t) => t.key === on);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    choose(tabs[(to + tabs.length) % tabs.length].key, true);
  };
  // as they were given, never through Children.toArray: it names a body the server sent as a reference by its place, so a save that made the
  // page longer rebuilt the tab, closing its form and dropping "Saved" (tests/test_panel_tabs.py)
  const bodies = [children].flat();
  return (
    <>
      <div ref={list} role="tablist" aria-label="Details" className="b-tabs" onKeyDown={keys}>
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`${id}-tab-${t.key}`}
            data-tab={t.key}
            aria-selected={t.key === on}
            aria-controls={`${id}-panel-${t.key}`}
            tabIndex={t.key === on ? 0 : -1}
            onClick={() => choose(t.key)}
            className="b-tab"
          >
            {t.label}
            {t.chip ? <><span className="sr-only"> · </span><StatusChip state={t.chip.state} words={t.chip.words} compact /></> : null}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => (
        <div key={t.key} role="tabpanel" id={`${id}-panel-${t.key}`} aria-labelledby={`${id}-tab-${t.key}`} hidden={t.key !== on} tabIndex={0} className="b-tabpanel">
          {bodies[i]}
        </div>
      ))}
    </>
  );
}
