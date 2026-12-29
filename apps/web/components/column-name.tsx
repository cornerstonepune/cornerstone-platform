/** A column of an upload file (ADR 0220): in words, then as the file spells it, which is what must be typed: "Paid on" over "paid_on". One word that reads the same is said once. */
export function ColumnName({ code }: { code: string }) {
  const words = code.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  return (
    <>
      {words}
      {code.includes("_") ? <span className="block text-[length:var(--text-label)] text-[var(--ink-muted)]">in the file: {code}</span> : null}
    </>
  );
}
