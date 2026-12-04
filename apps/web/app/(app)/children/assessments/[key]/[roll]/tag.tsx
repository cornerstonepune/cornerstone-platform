const LOOK = {
  skill: "bg-[var(--kind-skill-bg)] text-[var(--kind-skill)]",
  level: "bg-[var(--kind-assessment-bg)] text-[var(--kind-assessment)]",
  // why an answer waits for a person (S22 C1): amber, red where the educator is needed, grey where there is nothing written
  ok: "bg-[var(--state-ok-bg)] text-[var(--state-ok)]",
  wait: "bg-[var(--state-wait-bg)] text-[var(--state-wait)]",
  late: "bg-[var(--state-late-bg)] text-[var(--state-late)]",
  quiet: "bg-[var(--state-quiet-bg)] text-[var(--state-quiet)]",
};

/** A skill, a level or a reason as a coloured tag, always with its word. */
export function Tag({ of, children }: { of: keyof typeof LOOK; children: React.ReactNode }) {
  return <span className={`inline-block rounded-[var(--radius-control)] px-[var(--space-1)] text-[length:var(--text-caption)] ${LOOK[of]}`}>{children}</span>;
}
