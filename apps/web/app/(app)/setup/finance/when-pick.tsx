"use client";

import { useRouter } from "next/navigation";

type Group = { label: string; options: { label: string; href: string }[] };

/** Any other month, quarter or year, and which company: a list that opens what is chosen. */
export function WhenPick({ label, value, groups }: { label: string; value: string; groups: Group[] }) {
  const router = useRouter();
  return (
    <span className="b-when">
    <select aria-label={label} className="select" value={value} onChange={(e) => router.push(e.currentTarget.value)}>
      {groups.map((g) =>
        g.label ? (
          <optgroup key={g.label} label={g.label}>
            {g.options.map((o) => <option key={o.href} value={o.href}>{o.label}</option>)}
          </optgroup>
        ) : (
          g.options.map((o) => <option key={o.href} value={o.href}>{o.label}</option>)
        ),
      )}
    </select>
    </span>
  );
}
