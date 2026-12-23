import { readdirSync, statSync } from "node:fs";
import path from "node:path";

/** Every page of the console, by its folder. */
export const routesOf = (app) => (function walk(dir, pre = "") {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    if (!statSync(p).isDirectory()) return n === "page.tsx" ? [pre || "/"] : [];
    return walk(p, pre + (/^\(.*\)$/.test(n) ? "" : `/${n}`));
  });
})(app).sort((a, b) => a.split("[").length - b.split("[").length);
