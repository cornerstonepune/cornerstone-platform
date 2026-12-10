"use client";

import { usePathname, useSearchParams } from "next/navigation";
import Link from "@/components/link";

// The tabs of a part of the site (ADR 0213, P6/P7): Fees, Money and Stock each show one row of them on every page under it, so a
// person moves between the part's pages without the page drawing its own links. The current tab is the longest one the path starts
// with; `also` names more paths that light a tab (My claims holds /money/new). `keep` names search params that go with the person from
// tab to tab (the campus chosen on Stock). `count` is what waits on the person, shown only when something does. `hide` is a path the
// row stays off (a print page). `part` names the row for the specs: data-<part>-tabs.
export type SectionTab = { href: string; label: string; count?: number; also?: readonly string[] };

export function SectionTabs({ part, label, tabs, keep = [], hide }: { part: string; label: string; tabs: readonly SectionTab[]; keep?: readonly string[]; hide?: string }) {
  const here = usePathname();
  const q = useSearchParams();
  if (hide && here.startsWith(hide)) return null;
  const hits = (t: SectionTab) => [t.href, ...(t.also ?? [])].some((p) => here === p || here.startsWith(`${p}/`));
  const on = tabs.filter(hits).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const carry = new URLSearchParams(keep.flatMap((k) => (q.get(k) ? [[k, q.get(k)!]] : [])));
  return (
    <nav aria-label={label} {...{ [`data-${part}-tabs`]: "" }} className="b-tabs">
      {tabs.map((t) => (
        <Link key={t.href} href={carry.size ? `${t.href}?${carry}` : t.href} className="b-tab" aria-current={t.href === on ? "page" : undefined} data-tab={t.href.split("/").slice(2).join("-") || "home"}>
          {t.label}
          {t.count ? <span className="b-num" data-count={t.count}>({t.count.toLocaleString("en-IN")})</span> : null}
        </Link>
      ))}
    </nav>
  );
}
