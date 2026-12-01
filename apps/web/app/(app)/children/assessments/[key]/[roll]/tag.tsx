/** A skill or a level as a coloured tag, always with its word. */
export function Tag({ of, children }: { of: "skill" | "level"; children: React.ReactNode }) {
  const look = of === "skill" ? "bg-[var(--kind-skill-bg)] text-[var(--kind-skill)]" : "bg-[var(--kind-assessment-bg)] text-[var(--kind-assessment)]";
  return <span className={`inline-block rounded-[var(--radius-control)] px-[var(--space-1)] text-[length:var(--text-caption)] ${look}`}>{children}</span>;
}
