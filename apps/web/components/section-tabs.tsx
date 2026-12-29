"use client";

import { figure, type FigureId } from "@/lib/figures";
import { usePathname, useSearchParams } from "next/navigation";
import Link from "@/components/link";
import { Icon, type IconName } from "@/lib/icons";

// The tabs of a part of the site (ADR 0213, P6/P7): Fees, Money and Stock each show one row of them on every page under it, so a
// person moves between the part's pages without the page drawing its own links. The current tab is the longest one the path starts
// with; `also` names more paths that light a tab (My claims holds /money/new). `keep` names search params that go with the person from
// tab to tab (the campus chosen on Stock). `count` is what waits on the person, shown only when something does. `hide` is a path (or paths) the
// row stays off (a print page). `part` names the row for the specs: data-<part>-tabs. A tab's href (or an `also`) may carry a query, such as
// Curriculum's To review (`/setup/curriculum?view=review`): it lights only on that very path with those very params, and wins over the bare path.
// `within`: the pages inside a tab, a second and lighter row drawn while that tab is the open one (ADR 0322: Money out holds salaries, bills and claims).
export type SectionTab = { href: string; label: string; count?: number; icon?: IconName; also?: readonly string[]; within?: readonly SectionTab[]; /** the figure its count is (lib/figures.ts) */ figure?: FigureId };

/** `current`: the lit tab's href, when the page knows better than its address (My day opens its work tab for a filter in the address). */
/** `only`: drawn only while one of its tabs is the page (a layout that also holds pages of another part of the menu, ADR 0322). */
/** `extra`: one control at the row's end that is not a tab (Curriculum's Upload, a typed action). */
export function SectionTabs({ part, label, tabs, keep = [], hide, current, extra, only }: { part: string; label: string; tabs: readonly SectionTab[]; keep?: readonly string[]; hide?: string | readonly string[]; current?: string; extra?: React.ReactNode; only?: boolean }) {
  const here = usePathname();
  const q = useSearchParams();
  if (hide && [hide].flat().some((p) => here.startsWith(p))) return null;
  const fits = (p: string) => {
    const [path, query] = p.split("?");
    if (!query) return here === path || here.startsWith(`${path}/`);
    return here === path && [...new URLSearchParams(query)].every(([k, v]) => q.get(k) === v);
  };
  const hits = (t: SectionTab) => [t.href, ...(t.also ?? [])].some(fits);
  // a tab whose query fits wins over the bare path it shares; else the longest path wins
  const weight = (t: SectionTab) => ([t.href, ...(t.also ?? [])].some((p) => p.includes("?") && fits(p)) ? 10_000 : 0) + t.href.length;
  const lit = (row: readonly SectionTab[]) => row.filter(hits).sort((a, b) => weight(b) - weight(a))[0];
  const on = current ?? lit(tabs)?.href;
  if (only && !on) return null;
  const kept = new URLSearchParams(keep.flatMap((k) => (q.get(k) ? [[k, q.get(k)!]] : [])));
  const at = (href: string) => (kept.size ? `${href}${href.includes("?") ? "&" : "?"}${kept}` : href);
  const open = tabs.find((t) => t.href === on);
  const second = open?.within && open.within.length > 1 ? open.within : null;
  // the page is a tab's own page, not one inside it: the lit tab already says where she is, so a phone leaves the path out (blocks.css `[data-at-tab]`)
  const atTab = [...(open ? [open.href] : []), ...(second ?? []).map((t) => t.href)].some((p) => p.split("?")[0] === here);
  const row = (
    <nav aria-label={label} {...{ [`data-${part}-tabs`]: "" }} data-at-tab={atTab ? "" : undefined} className="b-tabs">
      {tabs.map((t) => (
        <Link key={t.href} href={at(t.href)} className="b-tab" aria-current={t.href === on ? "page" : undefined} data-tab={t.href.replace(/\?.*$/, "").split("/").slice(2).join("-") + (t.href.includes("?") ? `-${t.href.split("=").pop()}` : "") || "home"}>
          {t.icon ? <Icon name={t.icon} size={18} /> : null}
          {t.label}
          {t.count ? <span className="b-num" data-count={t.count} {...(t.figure ? figure(t.figure, t.count) : {})}>({t.count.toLocaleString("en-IN")})</span> : null}
        </Link>
      ))}
      {extra ? <span className="b-tabs-extra">{extra}</span> : null}
    </nav>
  );
  if (!open || !second) return row;
  return (
    <>
      {row}
      <nav aria-label={open.label} data-within={part} className="b-seg mt-[var(--space-2)]" data-segments="">
        {second.map((t) => (
          <Link key={t.href} href={at(t.href)} aria-current={t.href === lit(second)?.href ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
