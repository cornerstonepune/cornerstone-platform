import * as React from "react"
import { cn } from "@/lib/utils"
import { ICON_SIZE, Icon, type IconName } from "@/lib/icons"

// A ghost button that is only a drawing (as DS-kit .ib): 32 px, faint until the pointer is on it. It has no words, so
// `aria-label` is required and says what it does ("Open Asha's page").
export function IconButton({
  icon,
  className,
  type = "button",
  ...props
}: Omit<React.ComponentProps<"button">, "children" | "aria-label"> & { icon: IconName; "aria-label": string }) {
  return (
    <button
      type={type}
      data-slot="icon-button"
      className={cn(
        "inline-grid size-8 shrink-0 place-items-center rounded-[var(--radius-control)] border-0 bg-transparent text-[var(--ink-faint)] [transition:var(--press-transition)] hover:bg-[var(--surface)] hover:text-[var(--ink)] active:[transform:var(--press-transform)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus)] disabled:pointer-events-none disabled:opacity-40",
        className,
      )}
      {...props}
    >
      <Icon name={icon} size={ICON_SIZE.table} />
    </button>
  )
}
