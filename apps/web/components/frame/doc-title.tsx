"use client";

// The browser tab says which page it is (17 Dec 2026 screen audit: every tab read "Cornerstone · Assessment", so a person with three tabs open
// could not tell them apart). The page's own heading names the tab: "Fees · Cornerstone". Pages name themselves once, in their h1; nothing
// else to keep in step.
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";

const SUFFIX = "Cornerstone";

export function DocTitle() {
  const path = usePathname();
  const query = useSearchParams();
  useEffect(() => {
    const name = () => {
      const h1 = document.querySelector("main h1");
      const words = (h1?.textContent ?? "").replace(/\s+/g, " ").trim();
      // pages that share one heading over tabs (Assessments: Home assessments, Question bank...) add the open tab, so two tabs differ
      const tab = (document.querySelector('main [aria-current="page"], nav[aria-label$="tabs"] [aria-current="page"]')?.textContent ?? "").replace(/\s+/g, " ").trim();
      const both = tab && words && !words.includes(tab) ? `${tab} · ${words}` : words;
      const title = both ? `${both.slice(0, 60)} · ${SUFFIX}` : SUFFIX;
      if (document.title !== title) document.title = title;
    };
    name();
    // a streamed page draws its heading after the first paint
    const watch = new MutationObserver(name);
    watch.observe(document.body, { childList: true, subtree: true });
    const stop = window.setTimeout(() => watch.disconnect(), 8000);
    return () => {
      watch.disconnect();
      window.clearTimeout(stop);
    };
  }, [path, query]);
  return null;
}
