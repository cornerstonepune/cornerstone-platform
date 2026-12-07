// The design system's reference page (ADR 0153): ds-kit.src.html + the tokens of tokens.json (through tokens.css) + the fonts.
//   node docs/frontend/ds-kit/ds-kit.mjs                 write design/wireframes/DS-kit.html (fonts linked from ds-kit/fonts)
//   node docs/frontend/ds-kit/ds-kit.mjs --inline <out>  write one self-contained file (fonts inlined) to <out>, for publishing
//   node docs/frontend/ds-kit/ds-kit.mjs --check         write nothing; exit 1 if DS-kit.html is not what it would write
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const OUT = path.join(repo, "design/wireframes/DS-kit.html");
const FACES = [
  ["Inter", "inter-latin-wght-normal.woff2", "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD"],
  ["Inter", "inter-latin-ext-wght-normal.woff2", "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1E00-1E9F, U+20A0-20AB, U+20AD-20C0, U+2113"],
  ["Geist", "geist-latin-wght-normal.woff2", "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD"],
  ["Geist", "geist-latin-ext-wght-normal.woff2", "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1E00-1E9F, U+20A0-20AB, U+20AD-20C0, U+2113"],
];

export function page({ inline = false } = {}) {
  const src = readFileSync(path.join(here, "ds-kit.src.html"), "utf8");
  const tokens = readFileSync(path.join(repo, "apps/web/design-system/tokens.css"), "utf8").replace(/^\/\*[\s\S]*?\*\/\n/, "");
  const version = JSON.parse(readFileSync(path.join(here, "../tokens.json"), "utf8")).version;
  const fonts = FACES.map(([family, file, range]) => {
    const url = inline
      ? `data:font/woff2;base64,${readFileSync(path.join(here, "fonts", file)).toString("base64")}`
      : `../../docs/frontend/ds-kit/fonts/${file}`;
    return `@font-face{font-family:'${family}';font-style:normal;font-display:swap;font-weight:100 900;src:url('${url}') format('woff2-variations');unicode-range:${range}}`;
  }).join("\n");
  return src.replace("/*FONTS*/", fonts).replace("/*TOKENS*/", tokens).replace("/*VERSION*/", String(version));
}

const args = process.argv.slice(2);
if (args[0] === "--inline") writeFileSync(args[1], page({ inline: true }));
else if (args[0] === "--check") {
  if (readFileSync(OUT, "utf8") !== page()) { console.error("design/wireframes/DS-kit.html is stale: run node docs/frontend/ds-kit/ds-kit.mjs"); process.exit(1); }
} else writeFileSync(OUT, page());
