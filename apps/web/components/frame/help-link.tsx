"use client";

import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/lib/icons";
import { guideFor } from "@/lib/guide-path";

/** Help: the guide at this page's section (the guide's own pages: the guide's front). */
export function HelpLink() {
  const href = guideFor(usePathname());
  return (
    <Link href={href} aria-label="Help" title="How this page works" data-ux="help" className="flex min-h-[var(--tap)] items-center gap-[var(--space-2)] rounded-[var(--radius-control)] px-[var(--space-2)] text-[var(--ink)] no-underline hover:bg-[var(--surface)]">
      <Icon name="help" size={20} />
      Help
    </Link>
  );
}
