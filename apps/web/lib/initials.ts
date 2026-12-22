/** A person's initials: the first letters of the first and last word. Letters only: "Demo (sample)" gave "D(" (17 Dec audit), so brackets, dots and
 *  digits never become an initial. */
export function initialsOf(name: string): string {
  const words = name.replace(/\([^)]*\)/g, " ").split(/\s+/).map((w) => w.replace(/[^\p{L}]/gu, "")).filter(Boolean);
  return [words[0], words.length > 1 ? words[words.length - 1] : ""].map((w) => w?.[0] ?? "").join("").toUpperCase();
}
