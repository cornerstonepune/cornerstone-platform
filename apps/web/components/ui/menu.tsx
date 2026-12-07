"use client"
import * as React from "react"
import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button"

/** A small menu that floats under its ⋯ button (the person menu's look). Items are kit Buttons; an item closes it with `closest("details").open = false`. */
function Menu({ label, className, children, ...props }: Omit<React.ComponentProps<"details">, "children"> & { label: string; children: React.ReactNode }) {
  return (
    <details
      className={cn("relative inline-block", className)}
      onKeyDown={(e) => {
        if (e.key === "Escape") e.currentTarget.open = false
      }}
      {...props}
    >
      <summary
        aria-label={label}
        className={cn(buttonVariants({ variant: "secondary" }), "list-none cursor-pointer [&::-webkit-details-marker]:hidden")}
      >
        ⋯
      </summary>
      <div className="absolute top-full right-0 z-40 mt-[var(--space-1)] flex flex-col items-stretch gap-[var(--space-1)] rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--panel)] p-[var(--space-2)] whitespace-nowrap shadow-[var(--shadow-pop)]">
        {children}
      </div>
    </details>
  )
}

export { Menu }
