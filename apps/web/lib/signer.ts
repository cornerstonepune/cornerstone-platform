/** Who signed, as a page says it: a name without its role in brackets, and an address as the name it starts with ("asha.rane@…" is "Asha Rane"),
 *  so no tag carries a whole e-mail address (page check 161). */
export function signer(by: string | null | undefined): string {
  const said = (by ?? "").split(" (")[0].trim();
  if (!said.includes("@")) return said;
  return said.split("@")[0].split(/[^\p{L}]+/u).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") || said;
}
