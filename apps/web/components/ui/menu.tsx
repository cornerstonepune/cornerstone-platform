"use client"
import * as React from "react"
import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button"

/**
 * A small menu behind a ⋯ button (the person menu's look). Items are kit Buttons; an item closes it with `closest("details").open = false`.
 * The panel is `position: fixed`, placed from the ⋯ when it opens, so a table's own scroll box never clips it; it opens above when there is no room
 * below, and closes on scroll, resize, Escape (focus returns to the ⋯) and a press outside it.
 */
function Menu({ label, className, children, onKeyDown, onToggle, ...props }: Omit<React.ComponentProps<"details">, "children"> & { label: string; children: React.ReactNode }) {
  const box = React.useRef<HTMLDetailsElement>(null)
  const summary = React.useRef<HTMLElement>(null)
  const panel = React.useRef<HTMLDivElement>(null)
  const [open, setOpen] = React.useState(false)

  React.useEffect(() => {
    if (!open) return
    const close = () => {
      if (box.current) box.current.open = false
    }
    const place = () => {
      const s = summary.current?.getBoundingClientRect()
      const p = panel.current
      if (!s || !p) return
      const view = document.documentElement
      p.style.right = `${view.clientWidth - s.right}px`
      const room = view.clientHeight - s.bottom
      const above = room < p.offsetHeight + 2 * parseFloat(getComputedStyle(p).marginTop) && s.top > room
      p.style.top = above ? "auto" : `${s.bottom}px`
      p.style.bottom = above ? `${view.clientHeight - s.top}px` : "auto"
    }
    place()
    const shown = panel.current
    if (shown) shown.style.visibility = "visible" // `invisible` until placed, so it never paints at its old spot
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close()
    }
    const scroll = (e: Event) => {
      if (!panel.current?.contains(e.target as Node)) close()
    }
    document.addEventListener("pointerdown", away)
    window.addEventListener("scroll", scroll, true)
    window.addEventListener("resize", close)
    return () => {
      if (shown) shown.style.visibility = ""
      document.removeEventListener("pointerdown", away)
      window.removeEventListener("scroll", scroll, true)
      window.removeEventListener("resize", close)
    }
  }, [open])

  return (
    <details
      ref={box}
      className={cn("relative inline-block", className)}
      onToggle={(e) => {
        setOpen(e.currentTarget.open)
        onToggle?.(e)
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && e.currentTarget.open) {
          e.currentTarget.open = false
          summary.current?.focus()
        }
        onKeyDown?.(e)
      }}
      {...props}
    >
      <summary
        ref={summary}
        aria-label={label}
        className={cn(buttonVariants({ variant: "secondary" }), "list-none cursor-pointer [&::-webkit-details-marker]:hidden")}
      >
        ⋯
      </summary>
      {/* drawn only while open: a closed panel has no place yet, and left unplaced at its own spot it stood off a phone's screen and
          widened a table's scroll box (nightly 9 Dec, u43/u137) */}
      {open ? (
      <div
        ref={panel}
        className="invisible fixed z-40 my-[var(--space-1)] flex flex-col items-stretch gap-[var(--space-1)] rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--panel)] p-[var(--space-2)] whitespace-nowrap shadow-[var(--shadow-pop)]"
      >
        {children}
      </div>
      ) : null}
    </details>
  )
}

export { Menu }
