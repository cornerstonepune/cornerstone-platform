import { readFileSync } from "node:fs";
import path from "node:path";

// The tokens test's reader of apps/web/design-system/tokens.css (D-073; generated from tokens.json since UI-14), the one file the K2 educator's screens take
// every value from: a component writes a token's name, never a value. TEXT_PAIRS is each text colour those screens draw
// on its background, held to 4.5:1.
export const TEXT_PAIRS = [
  ["--ink", "--ground"],
  ["--ink-muted", "--ground"],
  ["--ink", "--panel"],
  ["--ink-muted", "--panel"],
  ["--link", "--ground"],
  ["--action-ink", "--action"],
  ["--state-wait", "--state-wait-bg"],
  ["--state-quiet", "--state-quiet-bg"],
  ["--state-ok", "--state-ok-bg"],
  ["--state-late", "--state-late-bg"],
  ["--kind-note", "--kind-note-bg"],
] as const;

/** The light-mode `:root` of tokens.css as name → value, var() chains resolved (for the test; never at run time). */
export function readTokens(file = path.resolve(__dirname, "../design-system/tokens.css")): Record<string, string> {
  const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const root = css.slice(css.indexOf(":root"), css.indexOf("@media"));
  const raw = Object.fromEntries([...root.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const resolve = (v: string, depth = 0): string => {
    const m = /^var\((--[\w-]+)\)$/.exec(v);
    return m && depth < 10 && raw[m[1]] ? resolve(raw[m[1]], depth + 1) : v;
  };
  return Object.fromEntries(Object.keys(raw).map((k) => [k, resolve(raw[k])]));
}

/** The least height of anything pressed at this width (ADR 0306): a thumb's 44 px on a phone or a tablet; on a desk, with a mouse, the kit's
 *  small button (`control-small`), above WCAG 2.5.8's 24 px. */
export const leastTap = (width: number): number => (width < 768 ? 44 : parseFloat(readTokens()["--control-small"]));

/** WCAG contrast of two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const lum = (h: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
